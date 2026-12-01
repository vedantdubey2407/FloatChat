"""Entry point kept at the project root so `uvicorn main:app` keeps working on Render/Railway."""

from app.main import app

__all__ = ["app"]

if __name__ == "__main__":
    import os

    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=True)
