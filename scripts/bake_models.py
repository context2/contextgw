# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Image build: the default embedder, reranker and token encoding, at pinned revisions and checked, into a folder."""
import hashlib
import os
import sys
from pathlib import Path

from contextgw.models.onnx import REVISIONS

# (model, file): SHA-256 of the file at the revision REVISIONS pins
FILES = {
    ("Xenova/bge-small-en-v1.5", "onnx/model_int8.onnx"):
        "bf64d05457cb391fa88d045faf5927a15ea36d96228ddf23ea970087afdc1197",
    ("Xenova/bge-small-en-v1.5", "tokenizer.json"): "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
    ("Xenova/ms-marco-MiniLM-L-6-v2", "onnx/model_int8.onnx"):
        "a13ec391ca99f49886694e12d3e800521f36d4267d7d448c34421c541a2baf50",
    ("Xenova/ms-marco-MiniLM-L-6-v2", "tokenizer.json"):
        "d241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66",
}
ENCODINGS = ("cl100k_base",)  # the tokenizer's default encoding


def main(out: Path) -> None:
    from huggingface_hub import hf_hub_download

    for (model, file), expected in FILES.items():
        path = hf_hub_download(model, file, revision=REVISIONS[model], cache_dir=out / "huggingface")
        if (found := hashlib.sha256(Path(path).read_bytes()).hexdigest()) != expected:
            sys.exit(f"{model} {file}: SHA-256 {found}, expected {expected}")
    os.environ["TIKTOKEN_CACHE_DIR"] = str(out / "tiktoken")
    import tiktoken

    for name in ENCODINGS:
        tiktoken.get_encoding(name)  # tiktoken checks each file against the SHA-256 it carries


if __name__ == "__main__":
    main(Path(sys.argv[1]))
