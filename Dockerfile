FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ENV CONTAINER=true

# 1. Install dependencies sistem, FFmpeg, Python3, curl, font, dan shared libs Chromium
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    gnupg \
    unzip \
    xz-utils \
    ffmpeg \
    python3 \
    python3-pip \
    libgl1 \
    libglib2.0-0 \
    libgbm1 \
    libnss3 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libxkbcommon0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libpangocairo-1.0-0 \
    libxshmfence1 \
    libgtk-3-0 \
    libasound2t64 \
    fonts-liberation \
    fonts-dejavu-core \
    fonts-freefont-ttf \
    fontconfig \
    && rm -rf /var/lib/apt/lists/* && fc-cache -fv

# 2. Install Node.js 22 LTS, n8n, dan HyperFrames CLI secara global
RUN mkdir -p /etc/apt/keyrings && \
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg && \
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" | tee /etc/apt/sources.list.d/nodesource.list && \
    apt-get update && apt-get install -y --no-install-recommends nodejs && \
    npm install -g n8n hyperframes && \
    rm -rf /var/lib/apt/lists/*

# 3. Install yt-dlp dan library Python untuk auto-crop wajah
RUN pip3 install --break-system-packages --no-cache-dir \
    yt-dlp \
    opencv-python-headless \
    numpy

# 4. Buat folder workspace dan user non-root (node) agar aman & konsisten
RUN useradd -m -s /bin/bash node && \
    mkdir -p /data/workspace /data/scripts /home/node/.n8n && \
    chown -R node:node /data /home/node

USER node
WORKDIR /home/node

# 5. Pre-download bundled Chromium untuk HyperFrames sebagai user node
RUN hyperframes browser ensure

EXPOSE 5678
CMD ["n8n", "start"]
