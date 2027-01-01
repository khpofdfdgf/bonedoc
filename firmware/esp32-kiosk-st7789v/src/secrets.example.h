#pragma once

// Copy thanh secrets.h va dien gia tri that. Khong commit secrets.h.
#define KIOSK_WIFI_SSID "TEN_WIFI"
#define KIOSK_WIFI_PASSWORD "MAT_KHAU_WIFI"

// May chu phong kham, khong co dau / cuoi. Co the dung http://IP:3000 trong
// LAN.
#define KIOSK_BASE_URL "http://192.168.1.10:3000"

// Ma kiosk nhan tu trang quan tri (chi hien mot lan khi tao/rotate).
#define KIOSK_TOKEN "K..."

// Ma phong kham neu may chu da tenant, vi du "PK001". De trong neu khong dung.
#define KIOSK_CLINIC_CODE "PK001"

// HTTPS production: thay bang cert PEM cua may chu.
// #define KIOSK_CA_CERT R"PEM(
// -----BEGIN CERTIFICATE-----
// ...
// -----END CERTIFICATE-----
// )PEM"