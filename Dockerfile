FROM python:3.11-slim

WORKDIR /app

# Install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Create cache directory for Hugging Face
ENV HF_HOME=/app/.cache/huggingface
RUN mkdir -p $HF_HOME && chmod 777 $HF_HOME

# Copy application files
COPY . .

# Create uploads directory with permissions
RUN mkdir -p uploads && chmod 777 uploads

# Expose port for Hugging Face Spaces
EXPOSE 7860

# Run Flask on port 7860 binding to all interfaces
CMD ["flask", "run", "--host=0.0.0.0", "--port=7860"]
