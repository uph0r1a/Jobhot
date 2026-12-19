# Stand-in service for scripts/test-ops-compose.sh: one image, behaviour chosen by the tag's build arguments. Needs only python3 in the base image.
ARG BASE=python:3.13-slim
FROM ${BASE}
ARG MODE=ok
ARG VERSION=x
ENV MODE=$MODE VERSION=$VERSION LD_LIBRARY_PATH=/usr/local/lib
COPY app.py /app.py
CMD ["python3","/app.py"]
