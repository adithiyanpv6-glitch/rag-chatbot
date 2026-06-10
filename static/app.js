/**
 * RAG Chatbot – Frontend Logic
 * Handles file upload, chat messaging, and UI interactions.
 */

// ---- DOM Elements ----
const chatContainer = document.getElementById("chatContainer");
const messagesEl = document.getElementById("messages");
const welcomeScreen = document.getElementById("welcomeScreen");
const chatInput = document.getElementById("chatInput");
const sendBtn = document.getElementById("sendBtn");
const uploadZone = document.getElementById("uploadZone");
const fileInput = document.getElementById("fileInput");
const uploadProgress = document.getElementById("uploadProgress");
const progressFill = document.getElementById("progressFill");
const progressText = document.getElementById("progressText");
const docList = document.getElementById("docList");
const emptyDocs = document.getElementById("emptyDocs");
const docCount = document.getElementById("docCount");
const clearDocsBtn = document.getElementById("clearDocsBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const menuToggle = document.getElementById("menuToggle");
const sidebar = document.getElementById("sidebar");
const toastContainer = document.getElementById("toastContainer");

// ---- State ----
let chatHistory = []; // Array of {role, content}
let isLoading = false;

// ============================================================
// TOAST NOTIFICATIONS
// ============================================================
function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
}

// ============================================================
// FILE UPLOAD
// ============================================================

// Click to browse
uploadZone.addEventListener("click", () => fileInput.click());

// Drag & drop
uploadZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    uploadZone.classList.add("dragover");
});

uploadZone.addEventListener("dragleave", () => {
    uploadZone.classList.remove("dragover");
});

uploadZone.addEventListener("drop", (e) => {
    e.preventDefault();
    uploadZone.classList.remove("dragover");
    if (e.dataTransfer.files.length) {
        handleFiles(e.dataTransfer.files);
    }
});

fileInput.addEventListener("change", () => {
    if (fileInput.files.length) {
        handleFiles(fileInput.files);
        fileInput.value = "";
    }
});

async function handleFiles(files) {
    for (const file of files) {
        await uploadFile(file);
    }
    refreshDocList();
}

async function uploadFile(file) {
    uploadProgress.style.display = "block";
    progressFill.style.width = "0%";
    progressFill.classList.add("indeterminate");
    progressText.textContent = `Uploading ${file.name}...`;

    const formData = new FormData();
    formData.append("file", file);

    // Cycle through status messages so user knows it's still alive
    const statusMessages = [
        `Parsing ${file.name}...`,
        "Loading AI model (first time may take a minute)...",
        "Generating embeddings...",
        "Indexing chunks into vector store...",
        "Almost there, still processing...",
        "This can take a moment for large files...",
    ];
    let msgIndex = 0;
    const statusInterval = setInterval(() => {
        msgIndex = Math.min(msgIndex + 1, statusMessages.length - 1);
        progressText.textContent = statusMessages[msgIndex];
    }, 5000);

    // 5-minute timeout for first-time model download
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 300000);

    try {
        const res = await fetch("/api/upload", {
            method: "POST",
            body: formData,
            signal: controller.signal,
        });

        clearTimeout(timeoutId);
        clearInterval(statusInterval);

        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error || "Upload failed");
        }

        progressFill.classList.remove("indeterminate");
        progressFill.style.width = "100%";
        progressText.textContent = data.message;
        showToast(data.message, "success");
    } catch (err) {
        clearTimeout(timeoutId);
        clearInterval(statusInterval);
        progressFill.classList.remove("indeterminate");

        const msg = err.name === "AbortError"
            ? "Upload timed out. Please try again."
            : err.message;
        progressText.textContent = `Error: ${msg}`;
        showToast(msg, "error");
    }

    setTimeout(() => {
        uploadProgress.style.display = "none";
        progressFill.style.width = "0%";
    }, 3000);
}

// ============================================================
// DOCUMENT LIST
// ============================================================
async function refreshDocList() {
    try {
        const res = await fetch("/api/documents");
        const data = await res.json();
        renderDocList(data.documents, data.total_chunks);
    } catch {
        // Ignore on initial load if server isn't ready
    }
}

function renderDocList(documents, totalChunks) {
    docCount.textContent = totalChunks;

    if (!documents.length) {
        docList.innerHTML = '<div class="empty-state" id="emptyDocs"><p>No documents uploaded yet</p></div>';
        return;
    }

    const fileIcons = {
        pdf: "📕",
        docx: "📘",
        txt: "📄",
        md: "📝",
        csv: "📊",
        json: "🔧",
    };

    docList.innerHTML = documents
        .map((doc) => {
            const ext = doc.name.split(".").pop().toLowerCase();
            const icon = fileIcons[ext] || "📄";
            return `
                <div class="doc-item">
                    <div class="doc-icon">${icon}</div>
                    <div class="doc-info">
                        <div class="doc-name" title="${doc.name}">${doc.name}</div>
                        <div class="doc-meta">${doc.chunks} chunks</div>
                    </div>
                </div>
            `;
        })
        .join("");
}

// ============================================================
// CHAT
// ============================================================
chatInput.addEventListener("input", () => {
    sendBtn.disabled = !chatInput.value.trim() || isLoading;
    autoResize(chatInput);
});

chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (!sendBtn.disabled) sendMessage();
    }
});

sendBtn.addEventListener("click", sendMessage);

function autoResize(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, 150) + "px";
}

async function sendMessage() {
    const query = chatInput.value.trim();
    if (!query || isLoading) return;

    // Hide welcome screen
    welcomeScreen.style.display = "none";

    // Render user message
    appendMessage("user", query);
    chatHistory.push({ role: "user", content: query });

    // Clear input
    chatInput.value = "";
    chatInput.style.height = "auto";
    sendBtn.disabled = true;
    isLoading = true;

    // Show typing indicator
    const typingEl = showTyping();

    try {
        const res = await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, history: chatHistory }),
        });

        const data = await res.json();

        removeTyping(typingEl);

        if (!res.ok) {
            throw new Error(data.error || "Chat request failed");
        }

        appendMessage("assistant", data.answer, data.sources);
        chatHistory.push({ role: "assistant", content: data.answer });
    } catch (err) {
        removeTyping(typingEl);
        appendMessage("assistant", `⚠️ Error: ${err.message}`);
        showToast(err.message, "error");
    }

    isLoading = false;
    sendBtn.disabled = !chatInput.value.trim();
    chatInput.focus();
}

function appendMessage(role, content, sources = []) {
    const div = document.createElement("div");
    div.className = `message ${role}`;

    const avatarLabel = role === "user" ? "You" : "AI";
    const avatarText = role === "user" ? "U" : "✦";

    let sourcesHtml = "";
    if (sources.length) {
        sourcesHtml = `
            <div class="message-sources">
                ${sources.map((s) => `<span class="source-tag">📄 ${s}</span>`).join("")}
            </div>
        `;
    }

    div.innerHTML = `
        <div class="message-avatar">${avatarText}</div>
        <div class="message-content">
            <div class="message-bubble">${formatMarkdown(content)}</div>
            ${sourcesHtml}
        </div>
    `;

    messagesEl.appendChild(div);
    scrollToBottom();
}

function showTyping() {
    const div = document.createElement("div");
    div.className = "message assistant";
    div.innerHTML = `
        <div class="message-avatar">✦</div>
        <div class="message-content">
            <div class="typing-indicator">
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
            </div>
        </div>
    `;
    messagesEl.appendChild(div);
    scrollToBottom();
    return div;
}

function removeTyping(el) {
    if (el && el.parentNode) el.remove();
}

function scrollToBottom() {
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

// ---- Simple Markdown Formatter ----
function formatMarkdown(text) {
    if (!text) return "";

    // Escape HTML
    let html = text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    // Code blocks (```)
    html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
        return `<pre><code class="lang-${lang}">${code.trim()}</code></pre>`;
    });

    // Inline code
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

    // Bold
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

    // Italic
    html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");

    // Unordered lists
    html = html.replace(/^[\-\*] (.+)$/gm, "<li>$1</li>");
    html = html.replace(/(<li>.*<\/li>\n?)+/g, (match) => `<ul>${match}</ul>`);

    // Ordered lists
    html = html.replace(/^\d+\. (.+)$/gm, "<li>$1</li>");

    // Line breaks -> paragraphs
    html = html
        .split(/\n\n+/)
        .map((p) => {
            p = p.trim();
            if (!p) return "";
            if (p.startsWith("<pre>") || p.startsWith("<ul>") || p.startsWith("<ol>") || p.startsWith("<li>")) {
                return p;
            }
            return `<p>${p.replace(/\n/g, "<br>")}</p>`;
        })
        .join("");

    return html;
}

// ============================================================
// CLEAR ACTIONS
// ============================================================
clearDocsBtn.addEventListener("click", async () => {
    if (!confirm("Clear all uploaded documents?")) return;

    try {
        await fetch("/api/clear", { method: "POST" });
        refreshDocList();
        showToast("All documents cleared", "info");
    } catch (err) {
        showToast("Failed to clear documents", "error");
    }
});

clearChatBtn.addEventListener("click", () => {
    chatHistory = [];
    messagesEl.innerHTML = "";
    welcomeScreen.style.display = "flex";
    showToast("Chat cleared", "info");
});

// ============================================================
// MOBILE SIDEBAR TOGGLE
// ============================================================
let overlay = document.createElement("div");
overlay.className = "sidebar-overlay";
document.body.appendChild(overlay);

menuToggle.addEventListener("click", () => {
    sidebar.classList.toggle("open");
    overlay.classList.toggle("active");
});

overlay.addEventListener("click", () => {
    sidebar.classList.remove("open");
    overlay.classList.remove("active");
});

// ============================================================
// INIT
// ============================================================
refreshDocList();
chatInput.focus();
