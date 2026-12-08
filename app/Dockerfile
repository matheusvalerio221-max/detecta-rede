FROM node:22-alpine
# ffmpeg (marca d'água, áudio dos vídeos), poppler-utils (PDF -> páginas), tesseract (leitura de imagens e PDFs escaneados)
RUN apk add --no-cache ffmpeg poppler-utils tesseract-ocr tesseract-ocr-data-por
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY package.json ./
COPY src ./src
COPY public ./public
COPY assets ./assets
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "--no-warnings", "src/server.js"]
