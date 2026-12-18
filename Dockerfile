FROM python:3.10-slim
ENV PYTHONUNBUFFERED=1 HF_HOME=/data/huggingface FLUX_OUTPUT=/data/outputs
WORKDIR /srv/flux
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --upgrade pip
RUN pip install --no-cache-dir torch==2.7.1 --index-url https://download.pytorch.org/whl/cu128 && pip install --no-cache-dir -r requirements.txt
COPY app app
COPY static static
EXPOSE 7890
CMD ["python", "-m", "app.server"]
