"""Single, lazily loaded FLUX.2 Klein pipeline shared by all local requests."""
import base64
import binascii
import hashlib
import io
import os
import re
import secrets
import threading
import time
import uuid
from pathlib import Path

os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent.parent / ".cache" / "huggingface"))

MODEL = "black-forest-labs/FLUX.2-klein-4B"
REVISION = "0eeac0d3d5a1179e84510324ffcac805059a296f"
OUTPUT = Path(os.environ.get("FLUX_OUTPUT", "outputs"))


class BusyError(Exception):
    pass


class StorageError(Exception):
    pass


def ensure_output_dir():
    """Create the output directory, or fail before inference if it cannot be used.

    If the host deletes a bind-mounted output directory, the container keeps
    the deleted directory: it still "exists" and looks writable, but creating
    files fails. A link count of zero identifies it.
    """
    try:
        OUTPUT.mkdir(parents=True, exist_ok=True)
        deleted = os.stat(OUTPUT).st_nlink == 0
    except OSError as exc:
        raise StorageError(f"The output folder cannot be used: {exc.strerror}.") from exc
    if deleted:
        raise StorageError("The output folder was deleted while the server was running. Recreate it "
                           "(mkdir outputs) and restart the server (docker compose restart).")


def resolve_seed(value):
    """Resolve a numeric or textual seed to a deterministic 31-bit integer."""
    if value is None:
        return secrets.randbelow(2**31)
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return secrets.randbelow(2**31)
        if len(value) > 128:
            raise ValueError("Text seed must be at most 128 characters.")
        if re.fullmatch(r"[+-]?[0-9]+", value):
            value = int(value)
        else:
            digest = hashlib.sha256(value.encode("utf-8")).digest()
            return int.from_bytes(digest[:4], "big") & 0x7fffffff
    if type(value) is not int or not 0 <= value <= 2147483647:
        raise ValueError("Seed must be text or an integer between 0 and 2147483647.")
    return value


def decode_reference(data):
    from PIL import Image, UnidentifiedImageError, ImageOps
    if not isinstance(data, str) or len(data) > 1_500_000 or not data.startswith("data:image/jpeg;base64,"):
        raise ValueError("Reference images must be JPEG data within the size limit.")
    try:
        raw = base64.b64decode(data.partition(",")[2], validate=True)
        with Image.open(io.BytesIO(raw)) as image:
            if image.format != "JPEG" or min(image.size) < 32 or max(image.size) > 768:
                raise ValueError("Reference image dimensions must be between 32 and 768 pixels.")
            return ImageOps.exif_transpose(image).convert("RGB")
    except (binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Invalid reference image data.") from exc


def load_fp8_pipeline(torch):
    from diffusers import Flux2KleinPipeline, Flux2Transformer2DModel
    from transformers import Qwen3ForCausalLM
    from torchao.quantization import Float8DynamicActivationFloat8WeightConfig, Float8WeightOnlyConfig, PerTensor, quantize_
    transformer = Flux2Transformer2DModel.from_pretrained(
        MODEL, subfolder="transformer", revision=REVISION, torch_dtype=torch.bfloat16, device_map="cuda")
    quantize_(transformer, Float8DynamicActivationFloat8WeightConfig(granularity=PerTensor()))
    torch.cuda.empty_cache()
    text_encoder = Qwen3ForCausalLM.from_pretrained(
        MODEL, subfolder="text_encoder", revision=REVISION, dtype=torch.bfloat16, device_map="cuda")
    # Klein consumes hidden states only; vocabulary logits are never used.
    text_encoder.lm_head = torch.nn.Identity()
    torch.cuda.empty_cache()
    quantize_(text_encoder, Float8WeightOnlyConfig())
    torch.cuda.empty_cache()
    pipe = Flux2KleinPipeline.from_pretrained(
        MODEL, revision=REVISION, torch_dtype=torch.bfloat16,
        transformer=transformer, text_encoder=text_encoder)
    pipe.vae.to("cuda")
    return pipe


class Generator:
    def __init__(self):
        self.lock = threading.Lock()
        self.pipe = None
        self.state = "idle"

    def generate(self, prompt, width=1024, height=1024, seed=None, images=None):
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4000:
            raise ValueError("Prompt must contain 1 to 4000 characters.")
        for value in (width, height):
            if type(value) is not int or value < 512 or value > 1024 or value % 32:
                raise ValueError("Width and height must be between 512 and 1024 and divisible by 32.")
        seed = resolve_seed(seed)
        if images is not None and (not isinstance(images, list) or len(images) > 8):
            raise ValueError("Provide up to 8 reference images.")
        references = [decode_reference(item) for item in (images or [])]
        ensure_output_dir()
        if not self.lock.acquire(blocking=False):
            raise BusyError("Another image is being generated. Please try again later.")
        started = time.monotonic()
        try:
            import torch
            if not torch.cuda.is_available():
                raise RuntimeError("CUDA GPU unavailable. Check the NVIDIA driver and nvidia-smi.")
            if not torch.cuda.is_bf16_supported():
                raise RuntimeError("The current GPU or driver does not support BF16.")
            if self.pipe is None:
                self.state = "loading"
                from diffusers import Flux2KleinPipeline
                mode = os.environ.get("FLUX_MODE", "fp8")
                if mode not in ("fp8", "offload", "gpu"):
                    raise ValueError("FLUX_MODE must be fp8, offload or gpu.")
                if mode == "fp8":
                    pipe = load_fp8_pipeline(torch)
                elif mode == "gpu":
                    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16, device_map="cuda")
                else:
                    pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16)
                    pipe.enable_model_cpu_offload()
                self.pipe = pipe
            self.state = "generating"
            torch.cuda.reset_peak_memory_stats()
            with torch.inference_mode():
                kwargs = dict(prompt=prompt.strip(), width=width, height=height,
                              num_inference_steps=4, guidance_scale=1.0,
                              generator=torch.Generator("cuda").manual_seed(seed))
                if references:
                    kwargs["image"] = references
                image = self.pipe(**kwargs).images[0]
            ensure_output_dir()
            image_id = str(uuid.uuid4())
            image.save(OUTPUT / f"{image_id}.png")
            return {"image_id": image_id, "url": f"/images/{image_id}.png", "seed": seed,
                    "width": width, "height": height,
                    "elapsed_ms": round((time.monotonic() - started) * 1000),
                    "peak_vram_mb": round(torch.cuda.max_memory_allocated() / 1024**2)}
        finally:
            self.state = "ready" if self.pipe is not None else "idle"
            self.lock.release()
