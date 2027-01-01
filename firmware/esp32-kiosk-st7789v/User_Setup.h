// TFT_eSPI User Setup for ESP32-S3 + ST7789V 240x320 + XPT2046 (separate SPI)
#pragma once

#define ST7789_DRIVER
#define TFT_WIDTH  240
#define TFT_HEIGHT 320

// Display SPI pins
#define TFT_MOSI 20
#define TFT_SCLK 18
#define TFT_MISO 19
#define TFT_CS    5
#define TFT_DC   16
#define TFT_RST  17
#define TFT_BL   21
#define TFT_BACKLIGHT_ON HIGH

// SPI speeds
#define SPI_FREQUENCY       27000000
#define SPI_READ_FREQUENCY  20000000
#define SPI_TOUCH_FREQUENCY  2500000

// Fonts
#define LOAD_GLCD
#define LOAD_FONT2
#define LOAD_FONT4
#define LOAD_FONT6
#define LOAD_FONT7
#define LOAD_GFXFF
#define SMOOTH_FONT
