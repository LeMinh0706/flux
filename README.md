# FLUX.2 Klein Studio

A local image generation server and showcase adapted from Z-Image Studio, using [FLUX.2 Klein 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B). Images are saved in `outputs/`; browse them at `/showcase`.

## Setup and run

Requires Python 3.10+, an NVIDIA CUDA GPU with BF16 support, a working driver, sufficient system RAM, and internet access for the initial model download. The model card estimates around 13 GB VRAM; requirements vary. The first request downloads the model and can take a while. FP8 quantization is enabled by default; the first request loads and quantizes the model.

```bash
python3 -m venv .venv
.venv/bin/pip install torch==2.7.1 --index-url https://download.pytorch.org/whl/cu128
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m app.server
```

Open `http://localhost:7890` or `http://<server-ip>:7890` from another device. The server listens on all interfaces and has no authentication; anyone who can reach it can generate and view images. Restrict access with a firewall or trusted network. For an HTTPS reverse proxy, set `FLUX_ALLOWED_ORIGINS` to its exact origin (comma-separated for multiple origins); this does not enable authentication.

Set `FLUX_MODE=gpu` for BF16 on the GPU or `FLUX_MODE=offload` for BF16 with CPU offload (which needs substantial RAM). Set `HF_HOME` to change the model cache (default `.cache/huggingface`) and `FLUX_OUTPUT` to change the output directory. Inference uses BF16, four steps and guidance 1.0. Only one generation runs at a time. Dimensions range from 512 to 1024 and must be divisible by 32. Numeric seeds or text seeds are supported.

The server and gallery run without loading the model; generation requires the dependencies and a working CUDA driver. Add up to eight reference images with the file picker, drag and drop, or paste. Images are resized in the browser to at most 512 pixels on the longest side and sent to Klein as individual references; the originals are not saved. More references can increase VRAM usage. MCP is not included.

## Docker

With Docker Compose and NVIDIA Container Toolkit installed, run `make up`; use `make logs`, `make restart`, or `make down` to manage the service. The model cache and outputs are shared with the host. Set `FLUX_UID` and `FLUX_GID` if your user is not UID/GID 1000.
