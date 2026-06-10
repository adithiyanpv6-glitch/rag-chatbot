"""
RAG Chatbot Backend
- Upload documents (PDF, DOCX, TXT)
- Chunk and embed with sentence-transformers
- Store in FAISS vector index
- Query with Groq LLM using retrieved context
"""

import os
import json
import uuid
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv
from groq import Groq

# Document parsers
from PyPDF2 import PdfReader
from docx import Document as DocxDocument

load_dotenv()

app = Flask(__name__, static_folder="static")
CORS(app)

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = "llama-3.3-70b-versatile"  # Fast & capable

# ---------------------------------------------------------------------------
# Global state (in-memory for simplicity)
# ---------------------------------------------------------------------------
embedding_model = None  # lazy-loaded
faiss_index = None
chunks: list[dict] = []  # {"id": str, "text": str, "source": str}
EMBED_DIM = 384  # all-MiniLM-L6-v2 dimension


def get_embedding_model():
    """Lazy-load the embedding model."""
    global embedding_model
    if embedding_model is None:
        print("[INFO] Loading embedding model (first time only)...")
        from sentence_transformers import SentenceTransformer
        embedding_model = SentenceTransformer("all-MiniLM-L6-v2")
        print("[OK] Embedding model loaded.")
    return embedding_model


def get_or_create_index():
    """Return the FAISS index, creating it if needed."""
    global faiss_index
    if faiss_index is None:
        import faiss
        faiss_index = faiss.IndexFlatIP(EMBED_DIM)
    return faiss_index


# ---------------------------------------------------------------------------
# Document parsing helpers
# ---------------------------------------------------------------------------

def parse_pdf(path: str) -> str:
    reader = PdfReader(path)
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def parse_docx(path: str) -> str:
    doc = DocxDocument(path)
    return "\n".join(p.text for p in doc.paragraphs)


def parse_txt(path: str) -> str:
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        return f.read()


PARSERS = {
    ".pdf": parse_pdf,
    ".docx": parse_docx,
    ".txt": parse_txt,
    ".md": parse_txt,
    ".csv": parse_txt,
    ".json": parse_txt,
}


def chunk_text(text: str, chunk_size: int = 500, overlap: int = 100) -> list[str]:
    """Split text into overlapping chunks by character count."""
    words = text.split()
    result = []
    i = 0
    while i < len(words):
        chunk_words = words[i : i + chunk_size]
        result.append(" ".join(chunk_words))
        i += chunk_size - overlap
    return [c for c in result if c.strip()]


# ---------------------------------------------------------------------------
# Routes – static files
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return send_from_directory("static", "index.html")


@app.route("/static/<path:path>")
def serve_static(path):
    return send_from_directory("static", path)


# ---------------------------------------------------------------------------
# Routes – API
# ---------------------------------------------------------------------------

@app.route("/api/upload", methods=["POST"])
def upload_document():
    """Upload and index a document."""
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400

    file = request.files["file"]
    if not file.filename:
        return jsonify({"error": "Empty filename"}), 400

    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in PARSERS:
        return jsonify({"error": f"Unsupported file type: {ext}. Supported: {list(PARSERS.keys())}"}), 400

    # Save file
    safe_name = f"{uuid.uuid4().hex}_{file.filename}"
    save_path = os.path.join(UPLOAD_DIR, safe_name)
    file.save(save_path)

    # Parse
    try:
        text = PARSERS[ext](save_path)
    except Exception as e:
        return jsonify({"error": f"Failed to parse file: {str(e)}"}), 500

    if not text.strip():
        return jsonify({"error": "No text could be extracted from the file"}), 400

    # Chunk
    text_chunks = chunk_text(text)

    # Embed in batches to prevent freezing on large documents
    import numpy as np
    model = get_embedding_model()
    
    print(f"[INFO] Encoding {len(text_chunks)} chunks for {file.filename}...")
    # encode handles batching internally if we pass batch_size, and shows progress
    embeddings = model.encode(
        text_chunks, 
        normalize_embeddings=True,
        batch_size=32, 
        show_progress_bar=True
    )
    embeddings = np.array(embeddings, dtype="float32")

    # Add to FAISS
    idx = get_or_create_index()
    start_id = len(chunks)
    idx.add(embeddings)

    for i, chunk in enumerate(text_chunks):
        chunks.append({
            "id": start_id + i,
            "text": chunk,
            "source": file.filename,
        })

    return jsonify({
        "message": f"Indexed {len(text_chunks)} chunks from '{file.filename}'",
        "chunks": len(text_chunks),
        "total_chunks": len(chunks),
    })


@app.route("/api/documents", methods=["GET"])
def list_documents():
    """List unique uploaded document names and chunk counts."""
    doc_map: dict[str, int] = {}
    for c in chunks:
        doc_map[c["source"]] = doc_map.get(c["source"], 0) + 1
    docs = [{"name": name, "chunks": count} for name, count in doc_map.items()]
    return jsonify({"documents": docs, "total_chunks": len(chunks)})


@app.route("/api/chat", methods=["POST"])
def chat():
    """RAG chat endpoint."""
    data = request.get_json(force=True)
    query = data.get("query", "").strip()
    history = data.get("history", [])  # list of {"role": ..., "content": ...}

    if not query:
        return jsonify({"error": "Empty query"}), 400

    if not GROQ_API_KEY:
        return jsonify({"error": "GROQ_API_KEY not set. Please add it to your .env file."}), 500

    # --- Retrieve relevant chunks ---
    context_text = ""
    sources = []

    if len(chunks) > 0:
        import numpy as np
        model = get_embedding_model()
        q_emb = model.encode([query], normalize_embeddings=True)
        q_emb = np.array(q_emb, dtype="float32")

        idx = get_or_create_index()
        k = min(5, idx.ntotal)
        scores, indices = idx.search(q_emb, k)

        seen = set()
        for score, i in zip(scores[0], indices[0]):
            if i < 0 or i >= len(chunks):
                continue
            chunk = chunks[i]
            context_text += f"\n---\n[Source: {chunk['source']}]\n{chunk['text']}\n"
            if chunk["source"] not in seen:
                sources.append(chunk["source"])
                seen.add(chunk["source"])

    # --- Build messages for Groq ---
    system_prompt = (
        "You are a helpful RAG (Retrieval-Augmented Generation) assistant. "
        "Answer the user's questions based on the provided context from their uploaded documents. "
        "If the context doesn't contain relevant information, say so honestly and try to help with general knowledge. "
        "Always cite which document the information comes from when possible. "
        "Be concise, accurate, and friendly."
    )

    if context_text:
        system_prompt += f"\n\n## Retrieved Context\n{context_text}"
    else:
        system_prompt += (
            "\n\nNo documents have been uploaded yet. Answer based on general knowledge "
            "and suggest the user upload relevant documents for more specific answers."
        )

    messages = [{"role": "system", "content": system_prompt}]

    # Add conversation history (last 10 turns)
    for msg in history[-10:]:
        messages.append({"role": msg["role"], "content": msg["content"]})

    messages.append({"role": "user", "content": query})

    # --- Call Groq ---
    try:
        client = Groq(api_key=GROQ_API_KEY)
        completion = client.chat.completions.create(
            model=GROQ_MODEL,
            messages=messages,
            temperature=0.7,
            max_tokens=2048,
        )
        answer = completion.choices[0].message.content
    except Exception as e:
        return jsonify({"error": f"Groq API error: {str(e)}"}), 500

    return jsonify({
        "answer": answer,
        "sources": sources,
        "chunks_searched": len(chunks),
    })


@app.route("/api/clear", methods=["POST"])
def clear_index():
    """Clear all indexed documents."""
    global faiss_index, chunks
    faiss_index = None
    chunks = []
    return jsonify({"message": "All documents cleared."})

# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import threading

    def warmup():
        """Pre-load the embedding model in the background so first upload is fast."""
        try:
            get_embedding_model()
        except Exception as e:
            print(f"[WARN] Model pre-load failed: {e}")

    # Start model download/load in background immediately
    threading.Thread(target=warmup, daemon=True).start()

    port = int(os.environ.get("PORT", 7860))
    print(f">>> RAG Chatbot starting on http://localhost:{port}")
    app.run(host="0.0.0.0", debug=True, port=port, use_reloader=False)
