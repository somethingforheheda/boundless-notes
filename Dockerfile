FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/boundless
COPY server.py web_access.py access.html access.js media_store.py notebook_api.py boundless.py LICENSE ./
COPY public/ ./public/
COPY ops/__init__.py ops/backup.py ops/standalone.py ./ops/
RUN mkdir -p data && chown 65534:65534 data
USER 65534:65534
ENTRYPOINT ["python3","-B","server.py"]
CMD ["private","--port","18644"]

