FROM python:3.11-slim

WORKDIR /app

# Installer les dépendances système et Python en une seule couche
# On ignore les erreurs apt et on utilise pip directement avec les wheels précompilées
COPY requirements.txt .

RUN pip install --no-cache-dir --only-binary=:all: \
    psycopg2-binary==2.9.10 \
    && pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
