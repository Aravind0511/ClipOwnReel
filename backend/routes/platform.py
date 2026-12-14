"""
ClipOwn Platform Detection Router
Provides /api/detect-url for validating and routing pasted URLs or search phrases.
"""

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from utils.platform_detector import detect_platform_url
from utils.url_validator import MAX_URL_LENGTH

router = APIRouter(prefix="/api", tags=["Platform Detection"])


class DetectUrlBody(BaseModel):
    input: str = Field(..., min_length=1, max_length=MAX_URL_LENGTH)


@router.get("/detect-url")
async def detect_url_get(
    url: str = Query(..., min_length=1, max_length=MAX_URL_LENGTH, description="URL or search phrase"),
):
    return detect_platform_url(url)


@router.post("/detect-url")
async def detect_url_post(body: DetectUrlBody):
    return detect_platform_url(body.input)
