FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --system --uid 10001 game && mkdir instance && chown game instance
COPY . .
USER game
EXPOSE 8000
CMD ["waitress-serve","--listen=0.0.0.0:8000","app:app"]
