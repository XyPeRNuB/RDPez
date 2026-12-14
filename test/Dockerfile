# Throwaway image for test/e2e.py: Electron's Linux libraries + Xvfb + Python Playwright (CDP only, no browsers).
FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends xvfb libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 \
    libdrm2 libxkbcommon0 libatspi2.0-0 python3-pip xdotool feh imagemagick && rm -rf /var/lib/apt/lists/* \
 && pip3 install --break-system-packages playwright==1.48.0
WORKDIR /app
