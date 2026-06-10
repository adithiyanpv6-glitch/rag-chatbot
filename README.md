# 🔮 RAG Chatbot – Powered by Groq

A beautiful RAG (Retrieval-Augmented Generation) chatbot that lets you upload documents and ask questions about them. Uses **Groq** for lightning-fast LLM inference and **FAISS** for semantic vector search.

![Python](https://img.shields.io/badge/Python-3.10+-blue)
![Groq](https://img.shields.io/badge/LLM-Groq-orange)
![FAISS](https://img.shields.io/badge/Vector%20DB-FAISS-green)

## ✨ Features

- **📄 Multi-format Document Upload** – PDF, DOCX, TXT, MD, CSV, JSON
- **🔍 Semantic Search** – Sentence-transformer embeddings + FAISS vector search
- **⚡ Fast Inference** – Groq's Llama 3.3 70B model for instant responses
- **💬 Chat History** – Multi-turn conversations with context
- **🎨 Beautiful UI** – Dark glassmorphism theme with smooth animations
- **📱 Responsive** – Works on desktop and mobile

## 🚀 Quick Start

### 1. Install Dependencies

```bash
pip install -r requirements.txt
```

### 2. Set Up Your API Key

Create a `.env` file in the project root:

```env
GROQ_API_KEY=your_groq_api_key_here
```

Get your free API key at [console.groq.com](https://console.groq.com).

### 3. Run the App

```bash
python app.py
```

Open [http://localhost:5000](http://localhost:5000) in your browser.

## 📖 How It Works

1. **Upload** – Drop your documents into the sidebar
2. **Chunk & Embed** – Text is split into chunks and embedded using `all-MiniLM-L6-v2`
3. **Search** – When you ask a question, the most relevant chunks are retrieved via FAISS
4. **Generate** – Retrieved context is sent to Groq's LLM to generate an accurate answer

## 🛠️ Tech Stack

| Component | Technology |
|-----------|-----------|
| Backend | Flask (Python) |
| LLM | Groq API (Llama 3.3 70B) |
| Embeddings | Sentence-Transformers (MiniLM) |
| Vector Search | FAISS |
| Frontend | Vanilla HTML/CSS/JS |

## 📁 Project Structure

```
RAG chatgpt/
├── app.py              # Flask backend
├── requirements.txt    # Python dependencies
├── .env                # API key (create this)
├── .env.example        # Template
├── static/
│   ├── index.html      # Main page
│   ├── style.css       # Dark theme styles
│   └── app.js          # Frontend logic
└── uploads/            # Uploaded files (auto-created)
```
