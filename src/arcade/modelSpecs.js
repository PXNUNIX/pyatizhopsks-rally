/*
 * Сопоставление игрового транспорта с реалистичными CC0-моделями tevy.dev (LOD2).
 * color — основной цвет кузова; height — желаемая высота в метрах;
 * lengthMul/widthMul — подгонка габаритов под игровые хитбоксы;
 * remove — узлы glTF, которые нужно убрать (такси-фонарь, прицеп).
 */
(function (PGS) {
  'use strict';

  PGS.ARCADE_MODEL_SPECS = Object.freeze({
    gaz24: { model: 'cityTaxi', color: 0xeee8d5, widthMul: 0.93, height: 1.48, lengthMul: 1.02, remove: ['roof_sign'] },
    gaz21: { model: 'classicCoupe', color: 0x8fc4b7, roofColor: 0xf2efe2, widthMul: 0.92, height: 1.38, lengthMul: 1.04 },
    m412: { model: 'familySedan', color: 0xd9531e, widthMul: 0.93, height: 1.4, lengthMul: 0.9 },
    uaz469: { model: 'suv', color: 0x55613a, widthMul: 0.93, height: 1.78, lengthMul: 0.9 },
    buh: { model: 'keiVan', color: 0x7c8a74, widthMul: 0.98, height: 1.92, lengthMul: 1.08 },
    gaz66: { model: 'pickupTruck', color: 0x3f5a32, widthMul: 1.02, height: 1.95, lengthMul: 1.02 },
    zil: { model: 'pickupTruck', color: 0x2f6fb5, roofColor: 0xf0f0ea, widthMul: 1.05, height: 2.05, lengthMul: 1.02 },
    paz672: { model: 'nonStepBus', color: 0xe8b82e, roofColor: 0xf5f1e0, widthMul: 0.94, height: 2.62, lengthMul: 1.16 },
    paz: { model: 'cityBus', color: 0xf4f4f2, roofColor: 0xf7f7f5, widthMul: 0.94, height: 2.68, lengthMul: 1.08 },
    laz: { model: 'cityBus', color: 0xf2efe2, roofColor: 0xf2efe2, widthMul: 0.94, height: 2.78, lengthMul: 0.92 },
    ikarus: { model: 'cityBus', color: 0xc8321e, roofColor: 0xf2efe2, widthMul: 0.96, height: 2.95, lengthMul: 0.95 },
    liaz677: { model: 'nonStepBus', color: 0xe8a11e, roofColor: 0xf5f1e0, widthMul: 0.94, height: 2.78, lengthMul: 1.04 },
    kamaz: { model: 'teamTruck', color: 0xd9601e, widthMul: 0.98, height: 2.95, lengthMul: 0.86, remove: ['trailer'], materialColors: { paint_white: 0xd9601e, paint_blue: 0x25282d, paint_accent: 0xd9601e } },
    kenworth: { model: 'semiTruck', color: 0x8c1420, widthMul: 0.97, height: 3.15, lengthMul: 1.04, remove: ['trailer'] },
    intl: { model: 'semiTruck', color: 0x1d3b7a, widthMul: 0.97, height: 3.1, lengthMul: 1.04, remove: ['trailer'] },
    liaz4292: { model: 'nonStepBus', color: 0x4aa8e8, roofColor: 0xeeeeee, widthMul: 0.94, height: 2.85, lengthMul: 0.95 },
    vaz: { model: 'hatchback', color: 0x5b2a5e, widthMul: 0.93, height: 1.35, lengthMul: 1.0 },
    izh: { model: 'estateCar', color: 0x2e7d9a, widthMul: 0.93, height: 1.4, lengthMul: 1.03 },
    mtz: { model: 'farmTractor', color: 0x2b6cb0, widthMul: 0.95, height: 2.72, lengthMul: 1.0 },
    pink: { model: 'hatchback', color: 0xff6fb0, widthMul: 0.93, height: 1.35, lengthMul: 1.03 },
    gibdd: { model: 'cityTaxi', color: 0xf4f6f8, widthMul: 0.93, height: 1.5, lengthMul: 1.0, remove: ['roof_sign'], police: true },
    merc: { model: 'familySedan', color: 0x08080a, widthMul: 0.93, height: 1.4, lengthMul: 0.98 },
    bmw: { model: 'cityTaxi', color: 0x08080a, widthMul: 0.93, height: 1.47, lengthMul: 1.0, remove: ['roof_sign'] },
    t4: { model: 'suv', color: 0x1f4a2c, widthMul: 0.93, height: 1.72, lengthMul: 1.0 }
  });

  PGS.ARCADE_TRAFFIC_POOL = Object.freeze([
    Object.freeze({ key: 'trafficHatch', model: 'hatchback', w: 1.85, l: 4.2, widthMul: 0.92, height: 1.38, lengthMul: 1.0, colors: Object.freeze([0x283d5a, 0x8b2922, 0x9aa0a6, 0x1f4a3a, 0xe4e1d8, 0x2a2d33]) }),
    Object.freeze({ key: 'trafficSedan', model: 'familySedan', w: 1.9, l: 4.8, widthMul: 0.9, height: 1.4, lengthMul: 0.98, colors: Object.freeze([0x17191d, 0x1b335c, 0x9da3a8, 0x5e1b22, 0xd9d5cb, 0x5e4a36]) }),
    Object.freeze({ key: 'trafficEstate', model: 'estateCar', w: 1.9, l: 4.7, widthMul: 0.92, height: 1.42, lengthMul: 1.0, colors: Object.freeze([0x2e6f7d, 0x3e5b3a, 0xb9a98a, 0x2c4c78]) }),
    Object.freeze({ key: 'trafficSuv', model: 'suv', w: 1.95, l: 4.65, widthMul: 0.9, height: 1.72, lengthMul: 0.95, colors: Object.freeze([0x5e1a1e, 0x233d2b, 0x16181b, 0x8a8f94]) }),
    Object.freeze({ key: 'trafficCoupe', model: 'classicCoupe', w: 1.85, l: 4.65, widthMul: 0.9, height: 1.32, lengthMul: 1.0, colors: Object.freeze([0x1f4a2c, 0x5e1a20, 0xd8cdb4, 0x22375e]) }),
    Object.freeze({ key: 'trafficVan', model: 'keiVan', w: 1.75, l: 3.9, widthMul: 0.95, height: 1.86, lengthMul: 1.05, colors: Object.freeze([0xe5e2da, 0x8c9298, 0x335a7a]) }),
    Object.freeze({ key: 'trafficPickup', model: 'pickupTruck', w: 2.0, l: 5.3, widthMul: 0.98, height: 1.86, lengthMul: 0.98, colors: Object.freeze([0xe2dfd6, 0x394a3a, 0x686d72]) })
  ]);
})(window.PGS = window.PGS || {});
