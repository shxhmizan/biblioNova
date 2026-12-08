"""Private, bounded profile images, re-encoded before storage."""

import io
import warnings

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from app.auth import Actor, get_actor
from app.db import get_db
from app.models import ProfilePhoto

router = APIRouter(prefix="/account", tags=["account"])
MAX_PHOTO_BYTES = 2 * 1024 * 1024


def signed_in(actor: Actor = Depends(get_actor)) -> str:
    if not actor.user_id:
        raise HTTPException(401, "Sign in to manage your profile")
    return actor.user_id


@router.get("/photo")
def get_photo(user_id: str = Depends(signed_in), db: Session = Depends(get_db)):
    photo = db.get(ProfilePhoto, user_id)
    if photo is None:
        raise HTTPException(404, "No profile photo")
    return Response(
        photo.content,
        media_type="image/png",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/photo", status_code=204)
async def upload_photo(
    request: Request, user_id: str = Depends(signed_in), db: Session = Depends(get_db)
):
    content = await request.body()
    if len(content) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Choose a photo smaller than 2 MB")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(content)) as image:
                if image.format not in {"JPEG", "PNG", "WEBP"}:
                    raise HTTPException(422, "Use a JPEG, PNG or WebP photo")
                if image.width * image.height > 16000000:
                    raise HTTPException(422, "Choose a photo smaller than 16 megapixels")
                image = ImageOps.exif_transpose(image)
                image.thumbnail((512, 512))
                output = io.BytesIO()
                image.convert("RGBA").save(output, format="PNG")
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise HTTPException(
            422, "This image could not be read. Use a JPEG, PNG or WebP photo."
        ) from exc
    photo = db.get(ProfilePhoto, user_id)
    if photo is None:
        photo = ProfilePhoto(user_id=user_id, content=output.getvalue())
        db.add(photo)
    else:
        photo.content = output.getvalue()
    db.commit()
    return Response(status_code=204)


@router.delete("/photo", status_code=204)
def remove_photo(user_id: str = Depends(signed_in), db: Session = Depends(get_db)):
    photo = db.get(ProfilePhoto, user_id)
    if photo:
        db.delete(photo)
        db.commit()
    return Response(status_code=204)
