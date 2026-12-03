"""Vetor visual das miniaturas (CLIP ViT-B/32, local na CPU, grátis e sem cota).

Entrada (stdin): uma linha JSON por miniatura: {"id": "<videoId>", "url": "https://i.ytimg.com/vi/<id>/mqdefault.jpg"}
Saída (stdout): uma linha JSON por miniatura: {"id": "…", "emb": "<base64 de 512 int8>"} ou {"id": "…", "error": "…"}.

A miniatura é 16:9 e o CLIP enxerga um quadrado: em vez de cortar as laterais (onde costuma estar o texto
e o rosto), completa com faixas pretas. O vetor sai quantizado em int8 (maior valor = 127): 512 bytes por imagem.
"""
import base64
import io
import json
import sys
import urllib.request

import clip
import numpy as np
import torch
from PIL import Image

BATCH = 32


def load(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Garimpo pessoal (miniaturas parecidas)"})
    with urllib.request.urlopen(req, timeout=15) as res:
        img = Image.open(io.BytesIO(res.read())).convert("RGB")
    side = max(img.size)
    square = Image.new("RGB", (side, side))
    square.paste(img, ((side - img.width) // 2, (side - img.height) // 2))
    return square


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def main():
    torch.set_num_threads(max(1, torch.get_num_threads()))
    model, preprocess = clip.load("ViT-B/32", device="cpu")
    model.eval()
    batch = []

    def flush():
        if not batch:
            return
        with torch.no_grad():
            feats = model.encode_image(torch.stack([t for _, t in batch])).float()
        # Escala por vetor (maior valor = 127): o cosseno não muda com a escala e o int8 guarda bem a forma.
        feats = feats / feats.abs().max(dim=-1, keepdim=True).values
        q = np.clip(np.round(feats.numpy() * 127), -127, 127).astype(np.int8)
        for (vid, _), row in zip(batch, q):
            emit({"id": vid, "emb": base64.b64encode(row.tobytes()).decode("ascii")})
        batch.clear()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        item = json.loads(line)
        try:
            batch.append((item["id"], preprocess(load(item["url"]))))
        except Exception as e:  # miniatura removida, rede fora: segue com as outras
            emit({"id": item["id"], "error": str(e)[:200]})
        if len(batch) >= BATCH:
            flush()
    flush()


if __name__ == "__main__":
    main()
