"""MQTT presence provider for Home Assistant / ESPHome sensors."""

from __future__ import annotations

import logging
import time

logger = logging.getLogger(__name__)


class MQTTPresenceProvider:
    """Subscribes to an MQTT topic for presence detection.

    Expects payload_on when person detected, payload_off when not.
    Returns None if no message received within heartbeat_timeout_s.
    """

    name = "mqtt"

    def __init__(
        self,
        host: str = "homeassistant.local",
        port: int = 1883,
        topic: str = "home/dashboard/presence",
        payload_on: str = "ON",
        payload_off: str = "OFF",
        heartbeat_timeout_s: float = 60,
        username: str = "",
        password: str = "",
    ) -> None:
        self._host = host
        self._port = port
        self._topic = topic
        self._payload_on = payload_on
        self._payload_off = payload_off
        self._heartbeat_timeout = heartbeat_timeout_s
        self._username = username
        self._password = password

        self._client = None
        self._present: bool | None = None
        self._last_message_time: float = 0

    def start(self) -> None:
        try:
            import paho.mqtt.client as mqtt
        except ImportError:
            logger.error("paho-mqtt not installed. Run: pip install paho-mqtt")
            return

        self._client = mqtt.Client()
        if self._username:
            self._client.username_pw_set(self._username, self._password)

        self._client.on_message = self._on_message
        self._client.on_connect = self._on_connect

        try:
            self._client.connect(self._host, self._port, keepalive=60)
            self._client.loop_start()
            logger.info("MQTT presence provider connected to %s:%d", self._host, self._port)
        except Exception as e:
            logger.error("Failed to connect to MQTT broker: %s", e)
            self._client = None

    def stop(self) -> None:
        if self._client:
            self._client.loop_stop()
            self._client.disconnect()
            self._client = None

    def _on_connect(self, client, userdata, flags, rc) -> None:
        logger.info("MQTT connected, subscribing to %s", self._topic)
        client.subscribe(self._topic)

    def _on_message(self, client, userdata, msg) -> None:
        payload = msg.payload.decode().strip()
        self._last_message_time = time.time()

        if payload == self._payload_on:
            self._present = True
        elif payload == self._payload_off:
            self._present = False
        else:
            logger.debug("Unknown MQTT payload: %s", payload)

    def is_present(self) -> bool | None:
        if self._client is None:
            return None

        # Check heartbeat timeout
        if self._present is not None:
            elapsed = time.time() - self._last_message_time
            if elapsed > self._heartbeat_timeout:
                logger.warning("MQTT heartbeat timeout (%.0fs)", elapsed)
                return None

        return self._present
