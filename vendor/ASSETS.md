# Источники и лицензии ассетов

## 3D-модели транспорта — tevy.dev (CC0 1.0)

Сайт: https://tevy.dev/models · лицензия CC0 1.0 (public domain, без обязательной атрибуции).

Использованы LOD2-версии `v1` (каталог `src/arcade/assets/modelsData.js`, GLB в base64; KTX2-карты нормалей шин удалены, геометрия meshopt не менялась):

- City Taxi — https://tevy.dev/models/city-taxi
- Classic 1970s Coupe — https://tevy.dev/models/classic-coupe
- Family Sedan — https://tevy.dev/models/family-sedan
- Five-Door Hatchback — https://tevy.dev/models/hatchback
- Family Estate Car — https://tevy.dev/models/estate-car
- Mid-Size SUV — https://tevy.dev/models/suv
- Kei Van — https://tevy.dev/models/kei-van
- Crew-Cab Pickup — https://tevy.dev/models/pickup-truck
- Semi Truck and Trailer — https://tevy.dev/models/semi-truck (прицеп скрыт при сборке)
- Farm Tractor — https://tevy.dev/models/farm-tractor
- Low-Floor City Bus — https://tevy.dev/models/city-bus
- Non-step City Bus — https://tevy.dev/models/non-step-city-bus
- Race Team Transporter — https://tevy.dev/models/team-truck (прицеп скрыт)

## PBR-текстуры — Poly Haven (CC0 1.0)

Сайт: https://polyhaven.com · лицензия CC0 1.0. Использованы карты 1K, уменьшенные до 768 px JPEG и упакованные в `src/arcade/assets/texturesData.js`:

- Asphalt Snow — https://polyhaven.com/a/asphalt_snow
- Snow 02 — https://polyhaven.com/a/snow_02
- Clean Asphalt — https://polyhaven.com/a/clean_asphalt

## Библиотеки

- three.js r128 — MIT, https://threejs.org
- GLTFLoader (three.js examples, r128; UMD-сборка) — MIT
- meshoptimizer `meshopt_decoder.js` (three.js examples, r128) — MIT, https://github.com/zeux/meshoptimizer
- Trystero 0.27.0 подключается динамически с jsDelivr во время сетевой игры — MIT, https://github.com/dmotz/trystero

## Пересборка

`tools/build-assets.ps1` ожидает исходные GLB/JPEG в `vendor/incoming/` (скачать по ссылкам выше) и заново собирает `modelsData.js` и `texturesData.js`.
