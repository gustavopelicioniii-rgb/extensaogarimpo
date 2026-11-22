"""Rostos nas capas e no avatar de canais do YouTube (OpenCV, local, sem IA e sem cota).

Entrada (stdin, JSON): {"models": "<pasta>", "channels": [{"id": "UC…", "avatar": url|null,
                         "thumbs": [{"videoId": "…", "url": "https://i.ytimg.com/…"}]}]}
Saída (stdout): uma linha JSON por canal com as contagens; quem decide é o worker em TypeScript.

Detector: YuNet. Reconhecimento (opcional, se o arquivo existir): SFace, para saber se o MESMO rosto
volta em várias capas (apresentador) ou se são rostos diferentes (personagens, figuras históricas).
"""
import json
import os
import sys
import urllib.request

import cv2
import numpy as np

YUNET = "face_detection_yunet_2023mar.onnx"
SFACE = "face_recognition_sface_2021dec.onnx"
MIN_AREA = 0.01  # rosto ocupa ao menos 1% da imagem: ignora rostos minúsculos ao fundo
SAME_PERSON = 0.363  # limiar de cosseno recomendado pelo SFace


def load(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Garimpo pessoal)"})
    with urllib.request.urlopen(req, timeout=15) as res:
        data = np.frombuffer(res.read(), dtype=np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


def faces(detector, img):
    h, w = img.shape[:2]
    detector.setInputSize((w, h))
    _, found = detector.detect(img)
    if found is None:
        return []
    return [f for f in found if (f[2] * f[3]) / float(w * h) >= MIN_AREA]


def main():
    payload = json.load(sys.stdin)
    models = payload["models"]
    detector = cv2.FaceDetectorYN.create(os.path.join(models, YUNET), "", (320, 320), 0.8, 0.3, 5000)
    sface = os.path.join(models, SFACE)
    recognizer = cv2.FaceRecognizerSF.create(sface, "") if os.path.exists(sface) else None

    def embed(img, face):
        return recognizer.feature(recognizer.alignCrop(img, face))

    for ch in payload["channels"]:
        out = {"id": ch["id"], "thumbs": 0, "withFace": [], "recurring": 0, "avatarFace": None,
               "avatarMatches": 0, "errors": 0, "recognition": recognizer is not None}
        feats = []  # (índice da capa, vetor)
        for i, t in enumerate(ch["thumbs"]):
            try:
                img = load(t["url"])
            except Exception:
                out["errors"] += 1
                continue
            if img is None:
                out["errors"] += 1
                continue
            out["thumbs"] += 1
            found = faces(detector, img)
            if found:
                out["withFace"].append(t["videoId"])
                if recognizer is not None:
                    for f in sorted(found, key=lambda f: -f[2] * f[3])[:3]:
                        feats.append((i, embed(img, f)))
        avatar_feat = None
        if ch.get("avatar"):
            try:
                img = load(ch["avatar"])
                found = faces(detector, img) if img is not None else []
                out["avatarFace"] = bool(found)
                if found and recognizer is not None:
                    avatar_feat = embed(img, max(found, key=lambda f: f[2] * f[3]))
            except Exception:
                out["errors"] += 1
        if recognizer is not None and feats:
            # Agrupa rostos parecidos; o tamanho do grupo é o nº de capas distintas com a mesma pessoa.
            parent = list(range(len(feats)))

            def root(a):
                while parent[a] != a:
                    parent[a] = parent[parent[a]]
                    a = parent[a]
                return a

            for a in range(len(feats)):
                for b in range(a + 1, len(feats)):
                    if feats[a][0] != feats[b][0] and recognizer.match(feats[a][1], feats[b][1], cv2.FaceRecognizerSF_FR_COSINE) >= SAME_PERSON:
                        parent[root(a)] = root(b)
            groups = {}
            for k, (thumb, _) in enumerate(feats):
                groups.setdefault(root(k), set()).add(thumb)
            out["recurring"] = max(len(g) for g in groups.values())
            if avatar_feat is not None:
                out["avatarMatches"] = len({thumb for thumb, f in feats
                                            if recognizer.match(avatar_feat, f, cv2.FaceRecognizerSF_FR_COSINE) >= SAME_PERSON})
        print(json.dumps(out), flush=True)


if __name__ == "__main__":
    main()
