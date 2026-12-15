FROM python:3.11-slim

WORKDIR /app

# Install dependencies
COPY requirements.txt .
RUN python -m pip install \
    --no-cache-dir \
    --retries 10 \
    --timeout 120 \
    -r requirements.txt

# Copy source
COPY . .

# Model file will be auto-trained on first startup if not present
EXPOSE 8001

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8001"]
