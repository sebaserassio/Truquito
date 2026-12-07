#!/usr/bin/env python3
"""Genera los clips de voz de public/audio/voz/<voz>/<slug>.mp3 y el índice index.json a partir de frases.json.

Se corre UNA vez, fuera del servidor (el proyecto no tiene build; los clips quedan commiteados). Requisitos (temporales, no van al repo):
  python3 -m venv venv && ./venv/bin/pip install piper-tts      # motor (GPL-3; solo se usa para generar, no se distribuye)
  modelos de rhasspy/piper-voices en huggingface.co: es_AR-daniela-high y es_MX-claude-high (.onnx y .onnx.json) en una carpeta
  ffmpeg con libmp3lame
Uso: ./venv/bin/python tools/voz/generar.py <carpeta-de-modelos> [--todo]   (por defecto solo genera los clips que faltan)
Para agregar una frase: sumarla en tools/voz/frases.js, `node tools/voz/frases.js > tools/voz/frases.json` y volver a correr este script.
"""
import json, os, subprocess, sys, tempfile, wave
from piper import PiperVoice

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SALIDA = os.path.join(RAIZ, "public", "audio", "voz")
VOCES = {  # id -> (modelo, nombre que se muestra)
    "ar": ("es_AR-daniela-high", "Daniela (Argentina)"),
    "mx": ("es_MX-claude-high", "Claude (México)"),
}
# recorta silencios de los extremos y nivela el volumen; mp3 mono liviano
FILTRO = ("silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse,"
          "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.06,areverse,"
          "loudnorm=I=-18:TP=-2:LRA=9")


def main():
    modelos = sys.argv[1]
    frases = json.load(open(os.path.join(os.path.dirname(__file__), "frases.json"), encoding="utf8"))
    indice = {"version": 1, "voces": {k: {"nombre": v[1]} for k, v in VOCES.items()}, "frases": {f["clave"]: f["slug"] for f in frases}}
    for vid, (modelo, _) in VOCES.items():
        voz = PiperVoice.load(os.path.join(modelos, modelo + ".onnx"))
        carpeta = os.path.join(SALIDA, vid)
        os.makedirs(carpeta, exist_ok=True)
        for f in frases:
            if os.path.exists(os.path.join(carpeta, f["slug"] + ".mp3")) and "--todo" not in sys.argv:
                continue  # incremental: solo se generan las frases nuevas (con --todo se regeneran todas)
            with tempfile.TemporaryDirectory() as tmp:
                wav = os.path.join(tmp, "x.wav")
                with wave.open(wav, "wb") as w:
                    voz.synthesize_wav(f["pron"], w)
                destino = os.path.join(carpeta, f["slug"] + ".mp3")
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-af", FILTRO, "-ar", "22050", "-ac", "1",
                                "-c:a", "libmp3lame", "-b:a", "40k", destino], check=True)
        print("listo", vid, len(frases), "clips", flush=True)
    with open(os.path.join(SALIDA, "index.json"), "w", encoding="utf8") as o:
        json.dump(indice, o, ensure_ascii=False, indent=1)
    print("índice escrito", flush=True)


main()
