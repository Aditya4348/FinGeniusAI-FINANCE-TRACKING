from datetime import date, datetime, time, timedelta, timezone

# WIB tidak mengenal daylight saving, jadi offset tetap setara dengan Asia/Jakarta
WIB = timezone(timedelta(hours=7), "WIB")


def now_wib() -> datetime:
    """Waktu sekarang dalam WIB, dipakai untuk menentukan 'hari ini' dan 'bulan ini'."""
    return datetime.now(WIB)


def start_of_day_utc(day: date) -> datetime:
    """Pukul 00.00 WIB pada tanggal tersebut, dinyatakan dalam UTC untuk query database."""
    return datetime.combine(day, time.min, tzinfo=WIB).astimezone(timezone.utc)


def parse_past_wib(value: str | None) -> datetime | None:
    """Ubah tanggal ISO 8601 dari AI menjadi datetime WIB; tidak valid atau masa depan menjadi None.

    Tanpa zona waktu dianggap WIB. Tanpa jam memakai pukul 00.00, kecuali hari ini memakai waktu sekarang.
    """
    try:
        parsed = datetime.fromisoformat((value or "").strip())
        parsed = parsed.replace(tzinfo=WIB) if parsed.tzinfo is None else parsed.astimezone(WIB)
    except (ValueError, OverflowError):
        return None

    now = now_wib()
    if parsed.year < 2000 or parsed.date() > now.date():
        return None
    has_no_time = len((value or "").strip()) <= 10
    if parsed > now or (has_no_time and parsed.date() == now.date()):
        return now
    return parsed
