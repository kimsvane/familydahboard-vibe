from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LoginRequest(Model):
    password: str = Field(min_length=1, max_length=512)


class CalendarCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=8, max_length=2000)
    source_type: Literal["ics", "webcal"] = "ics"
    kind: Literal["calendar", "school"] = "calendar"
    color: str = Field(default="#5c7cfa", min_length=4, max_length=20)
    enabled: bool = True


class CalendarUpdate(Model):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    url: Optional[str] = Field(default=None, min_length=8, max_length=2000)
    source_type: Optional[Literal["ics", "webcal"]] = None
    kind: Optional[Literal["calendar", "school"]] = None
    color: Optional[str] = Field(default=None, min_length=4, max_length=20)
    enabled: Optional[bool] = None


class BirthdayCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    birth_date: date
    color: str = Field(default="#f59e0b", min_length=4, max_length=20)
    notes: str = Field(default="", max_length=2000)


class BirthdayUpdate(Model):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    birth_date: Optional[date] = None
    color: Optional[str] = Field(default=None, min_length=4, max_length=20)
    notes: Optional[str] = Field(default=None, max_length=2000)


class MemberCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    color: str = Field(default="#5c7cfa", min_length=4, max_length=20)
    avatar_url: Optional[str] = Field(default=None, max_length=2000)


class MemberUpdate(Model):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    color: Optional[str] = Field(default=None, min_length=4, max_length=20)
    avatar_url: Optional[str] = Field(default=None, max_length=2000)
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class FrameCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=8, max_length=2000)
    height: int = Field(default=320, ge=160, le=1400)
    accent: str = Field(default="#5c7cfa", min_length=4, max_length=20)
    visible: bool = True


class FrameUpdate(Model):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    url: Optional[str] = Field(default=None, min_length=8, max_length=2000)
    height: Optional[int] = Field(default=None, ge=160, le=1400)
    accent: Optional[str] = Field(default=None, min_length=4, max_length=20)
    visible: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class NoteCreate(Model):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(default="", max_length=10000)
    color: str = Field(default="#64748b", min_length=4, max_length=20)
    pinned: bool = False


class NoteUpdate(Model):
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    body: Optional[str] = Field(default=None, max_length=10000)
    color: Optional[str] = Field(default=None, min_length=4, max_length=20)
    pinned: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class ChecklistCreate(Model):
    text: str = Field(min_length=1, max_length=500)
    due_date: Optional[date] = None


class EventReminderCreate(Model):
    source_kind: Literal["calendar", "school"] = "calendar"
    source_id: Optional[int] = None
    match_mode: Literal["exact", "contains"] = "exact"
    match_value: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=200)
    # Hvor tidligt huskelinjen må dukke op før aftalen. Timegange uden for
    # en uge giver ingen mening på en hverdagsvæg.
    lead_hours: int = Field(default=12, ge=0, le=168)


class EventReminderUpdate(Model):
    source_kind: Optional[Literal["calendar", "school"]] = None
    source_id: Optional[int] = None
    match_mode: Optional[Literal["exact", "contains"]] = None
    match_value: Optional[str] = Field(default=None, min_length=1, max_length=200)
    text: Optional[str] = Field(default=None, min_length=1, max_length=200)
    lead_hours: Optional[int] = Field(default=None, ge=0, le=168)
    enabled: Optional[bool] = None


class ChecklistUpdate(Model):
    text: Optional[str] = Field(default=None, min_length=1, max_length=500)
    done: Optional[bool] = None
    due_date: Optional[date] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class ChoreCreate(Model):
    member_id: Optional[int] = Field(default=None, ge=1)
    title: str = Field(min_length=1, max_length=200)
    period: Literal["morning", "afternoon", "evening", "weekend"] = "morning"


class ChoreUpdate(Model):
    member_id: Optional[int] = Field(default=None, ge=1)
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    period: Optional[Literal["morning", "afternoon", "evening", "weekend"]] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class ChoreCheck(Model):
    # Feltet heder "date" i API'et, men kan ikke hede det internt: så skygger
    # det for dato-typen i klassens krop.
    checked_date: Optional[date] = Field(default=None, alias="date")
    done: bool = True


class CameraCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    host: str = Field(min_length=3, max_length=500)
    username: str = Field(default="", max_length=320)
    password: str = Field(default="", max_length=200)
    channel: int = Field(default=0, ge=0, le=31)
    person_enabled: bool = True
    vehicle_enabled: bool = True
    snapshots_enabled: bool = True
    popup_enabled: bool = True
    live_stream_url: str = Field(default="", max_length=2000)


class CameraUpdate(Model):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    host: Optional[str] = Field(default=None, min_length=3, max_length=500)
    username: Optional[str] = Field(default=None, max_length=320)
    password: Optional[str] = Field(default=None, max_length=200)
    channel: Optional[int] = Field(default=None, ge=0, le=31)
    person_enabled: Optional[bool] = None
    vehicle_enabled: Optional[bool] = None
    snapshots_enabled: Optional[bool] = None
    popup_enabled: Optional[bool] = None
    live_stream_url: Optional[str] = Field(default=None, max_length=2000)
    sort_order: Optional[int] = Field(default=None, ge=0, le=10000)


class SonosSpeakerCreate(Model):
    name: str = Field(default="", max_length=120)
    host: str = Field(min_length=3, max_length=300)


class SonosSpeakerUpdate(Model):
    name: Optional[str] = Field(default=None, max_length=120)
    host: Optional[str] = Field(default=None, min_length=3, max_length=300)


class SonosCommand(Model):
    action: Literal[
        "play",
        "pause",
        "stop",
        "next",
        "previous",
        "volume",
        "volume_relative",
        "group_volume",
        "mute",
        "line_in",
        "join",
        "unjoin",
        "unjoin_all",
        "party",
        "play_favorite",
    ]
    speaker_id: str = Field(default="", max_length=80)
    target_id: str = Field(default="", max_length=80)
    favorite_id: str = Field(default="", max_length=80)
    value: Optional[int] = Field(default=None, ge=-100, le=100)


class SonosFavoriteAction(Model):
    favorite_id: str = Field(min_length=1, max_length=80)


class SonosSceneTarget(Model):
    speaker_id: str = Field(min_length=1, max_length=80)
    volume: int = Field(default=0, ge=0, le=100)
    mute: bool = False


class SonosSceneGroup(Model):
    coordinator_id: str = Field(min_length=1, max_length=80)
    member_ids: list[str] = Field(default_factory=list, max_length=40)


class SonosSceneCreate(Model):
    name: str = Field(min_length=1, max_length=120)
    targets: list[SonosSceneTarget] = Field(default_factory=list, max_length=40)
    groups: list[SonosSceneGroup] = Field(default_factory=list, max_length=20)
    favorite_id: str = Field(default="", max_length=80)


class SettingsUpdate(Model):
    display_name: Optional[str] = Field(default=None, max_length=120)
    header_title: Optional[str] = Field(default=None, max_length=120)
    greeting: Optional[str] = Field(default=None, max_length=240)
    timezone: Optional[str] = Field(default=None, max_length=80)
    location_name: Optional[str] = Field(default=None, max_length=120)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    temperature_unit: Optional[Literal["celsius", "fahrenheit"]] = None
    show_seconds: Optional[bool] = None
    weather_enabled: Optional[bool] = None
    forside_layout: Optional[Literal["primary", "secondary"]] = None
    forside_tab: Optional[Literal["events", "switches", "temperatures"]] = None
    homeassistant_url: Optional[str] = Field(default=None, max_length=300)
    homeassistant_token: Optional[str] = Field(default=None, max_length=300)
    homeassistant_switches: Optional[str] = Field(default=None, max_length=20000)
    homeassistant_temperatures: Optional[str] = Field(default=None, max_length=20000)
    season_theme: Optional[Literal["none", "jul", "halloween", "foraar", "efteraar", "sommer"]] = None
    theme: Optional[Literal["auto", "dark", "light"]] = None
    theme_day_start: Optional[str] = Field(
        default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$"
    )
    theme_night_start: Optional[str] = Field(
        default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$"
    )
    reminders_enabled: Optional[bool] = None
    reminders_source: Optional[Literal["caldav", "bridge"]] = None
    reminders_bridge_url: Optional[str] = Field(default=None, max_length=300)
    reminders_bridge_token: Optional[str] = Field(default=None, max_length=200)
    reminders_username: Optional[str] = Field(default=None, max_length=320)
    reminders_app_password: Optional[str] = Field(default=None, max_length=200)
    reminders_list_name: Optional[str] = Field(default=None, max_length=200)
    reminders_list_href: Optional[str] = Field(default=None, max_length=1000)
    reminders_sync_minutes: Optional[int] = Field(default=None, ge=1, le=120)
    notes_source: Optional[Literal["bridge", "imap"]] = None
    notes_imap_enabled: Optional[bool] = None
    notes_imap_username: Optional[str] = Field(default=None, max_length=320)
    notes_imap_app_password: Optional[str] = Field(default=None, max_length=200)
    notes_imap_host: Optional[str] = Field(default=None, max_length=200)
    notes_imap_note_title: Optional[str] = Field(default=None, max_length=200)
    aula_enabled: Optional[bool] = None
    aula_sync_minutes: Optional[int] = Field(default=None, ge=1, le=240)
    reolink_poll_seconds: Optional[int] = Field(default=None, ge=2, le=60)
    reolink_close_delay: Optional[int] = Field(default=None, ge=0, le=60)
    reolink_live_delay: Optional[int] = Field(default=None, ge=0, le=60)
    sonos_enabled: Optional[bool] = None
    sonos_poll_seconds: Optional[int] = Field(default=None, ge=2, le=60)
    log_level: Optional[Literal["error", "warning", "info", "debug"]] = None
    today_layout_mode: Optional[Literal["auto", "manual"]] = None
    today_layout: Optional[str] = Field(default=None, max_length=20000)
    today_columns: Optional[int] = Field(default=None, ge=1, le=8)
    today_custom_css: Optional[str] = Field(default=None, max_length=20000)
    weather_icon_set: Optional[Literal["meteocons", "erikflowers", "weathericons"]] = None


class HaToggleRequest(Model):
    entity_id: str = Field(min_length=1, max_length=80)
    service: Literal["turn_on", "turn_off", "toggle"] = "toggle"


class NotesIcloudSaveRequest(Model):
    content: str = Field(default="", max_length=10000)
