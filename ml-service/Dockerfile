FROM python:3.13-slim
WORKDIR /service
ENV PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
COPY ml-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home optibud
COPY ml-service/*.py ml-service/category_corpus.tsv ./
USER optibud
CMD ["uvicorn", "service:app", "--host", "0.0.0.0", "--port", "8001"]
