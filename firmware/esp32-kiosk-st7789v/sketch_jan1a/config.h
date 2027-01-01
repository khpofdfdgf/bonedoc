#pragma once

#include <Arduino.h>

#define KIOSK_FIRMWARE_VERSION "1.0.0"
#define KIOSK_HTTP_TIMEOUT_MS 12000
#define KIOSK_WIFI_TIMEOUT_MS 20000
#define KIOSK_DEFAULT_IDLE_SECONDS 60
#define KIOSK_TICKET_IDLE_SECONDS 20
#define KIOSK_MAX_NUMERIC_INPUT 12
#define KIOSK_MAX_NAME_INPUT 48

// ST7789V 240x320, XPT2046 touch tren bus SPI rieng (khong chung chan voi LCD).
#define KIOSK_HAS_TOUCH 1
#define KIOSK_CALIBRATE_ON_FIRST_BOOT 1
#define KIOSK_TOUCH_NAMESPACE "kiosk"
#define KIOSK_TOUCH_CAL_KEY "touchcal2"

// Chan cam ung doc lap.
#define KIOSK_TOUCH_CLK 12
#define KIOSK_TOUCH_DIN 11
#define KIOSK_TOUCH_DO 13
#define KIOSK_TOUCH_CS 14
#define KIOSK_TOUCH_IRQ 15

// Mac dinh chi dung de bien dich. Nap firmware that can src/secrets.h.
#if __has_include("secrets.h")
#include "secrets.h"
#else
#warning "Thieu src/secrets.h: copy secrets.example.h va dien WiFi/API/kiosk token"
#define KIOSK_WIFI_SSID ""
#define KIOSK_WIFI_PASSWORD ""
#define KIOSK_BASE_URL "http://192.168.1.10:3000"
#define KIOSK_TOKEN ""
#define KIOSK_CLINIC_CODE ""
#endif

#ifndef KIOSK_CLINIC_CODE
#define KIOSK_CLINIC_CODE ""
#endif

// HTTPS production: khai bao KIOSK_CA_CERT trong secrets.h (PEM).
// Neu khong khai bao, HTTPS dung setInsecure() cho moi truong thu nghiem.