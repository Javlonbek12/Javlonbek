import { describe, expect, it } from "vitest";

import {
  channelGroup,
  countsAsRetail,
  equipmentClass,
  familyOf,
  gradeOf,
  hasBackwall,
  levelOf,
  mechanicOf,
  sellInKind,
} from "./rules";

// The rules of the section (spec §3–§5) on the values the export uses, written a little
// differently on purpose: spaces and capitals must not change a level or a channel.

describe("levels of the chain", () => {
  it("KT&G's own sales are sell-in, whatever the channel", () => {
    expect(levelOf("KT&G Global Tas", "Дистрибьютор /Distributor")).toBe("sellIn");
    expect(levelOf("  kt&g global tas ", "Сетевой магазин (Local chain)")).toBe("sellIn");
  });

  it("a branch's sales: sub-dealer, technical, sell-through", () => {
    expect(levelOf("Тест регион 1", "Суб - Дилер / Sub-dealer")).toBe("subDealer");
    expect(levelOf("Тест регион 1", "суб-дилер / SUB-DEALER")).toBe("subDealer");
    expect(levelOf("Тест регион 1", "Дистрибьютор /Distributor")).toBe("technical");
    expect(levelOf("Тест регион 1", "Розница (Retail)")).toBe("sellThrough");
    expect(levelOf("Тест регион 1", "Не указан канал / Channel not specified")).toBe("sellThrough");
  });

  it("the sub-dealer and technical rows count as the shelf only with the setting", () => {
    expect(countsAsRetail("sellThrough", false)).toBe(true);
    expect(countsAsRetail("subDealer", false)).toBe(false);
    expect(countsAsRetail("technical", false)).toBe(false);
    expect(countsAsRetail("subDealer", true)).toBe(true);
    expect(countsAsRetail("technical", true)).toBe(true);
    expect(countsAsRetail("sellIn", true)).toBe(false);
  });
});

describe("channels", () => {
  it.each([
    ["Розница (Retail)", "retail"],
    ["  РОЗНИЦА  (retail) ", "retail"],
    ["Оптовая розница (Wholesale)", "wholesale"],
    ["Сетевой магазин (Local chain)", "chain"],
    ["Уличный Торговец / (Street Hawker)", "street"],
    ["C&C - center", "cc"],
    ["C&C - west", "cc"],
    ["c&c - EAST", "cc"],
    ["S-retail", "sretail"],
    ["Не указан канал / Channel not specified", "unspecified"],
    ["Другие", "unspecified"],
    ["", "unspecified"],
    ["Суб - Дилер / Sub-dealer", "subDealer"],
    ["Дистрибьютор /Distributor", "distributor"],
  ])("«%s» → %s", (value, group) => {
    expect(channelGroup(value)).toEqual({ group, known: true });
  });

  it("an unknown channel is «not specified» and flagged", () => {
    expect(channelGroup("Тестовый новый канал")).toEqual({ group: "unspecified", known: false });
  });

  it("sell-in by the buyer's channel", () => {
    expect(sellInKind("distributor")).toBe("distributor");
    expect(sellInKind("chain")).toBe("ka");
    expect(sellInKind("wholesale")).toBe("ws");
    expect(sellInKind("unspecified")).toBe("other");
  });
});

describe("promo mechanics", () => {
  it.each([
    ["Другие", "none"],
    ["", "none"],
    ["Penetration 50+5 BWD", "penetration"],
    ["Penetration 25+5 NO BWD", "penetration"],
    ["New TEST 4 SKU 20+4 first order", "penetration"],
    ["Repeat 5+1", "repeat"],
    ["New TEST 4 SKU 5+1 second order", "repeat"],
    ["Retro bonus for wholesaler", "retro"],
    ["POG RS | Оптовые ретро-скидки/бонусы", "retro"],
    ["2% WS", "discount"],
    ["-2% выборочным заказам", "discount"],
    ["5% for dealer and 4 box", "discount"],
    ["15+3", "bonus"],
    ["Lego box WS 10+1", "bonus"],
    ["10+1 (Test)", "bonus"],
    ["Promotion For Test September", "other"],
  ])("«%s» → %s", (name, mechanic) => {
    expect(mechanicOf(name)).toBe(mechanic);
  });
});

describe("brand family, backwall, equipment, grade", () => {
  it("takes the family from the start of the SKU name", () => {
    expect(familyOf("ESSE Test")).toBe("ESSE");
    expect(familyOf("Esse Test Grip Style")).toBe("ESSE");
    expect(familyOf("Bohem Test")).toBe("Bohem");
    expect(familyOf("Pine Test KS")).toBe("Pine");
    expect(familyOf("Blooming Test On")).toBe("Blooming");
    expect(familyOf("Simple E-ON Test")).toBe("Simple E-ON");
    expect(familyOf("SKU-TEST-001")).toBe("other");
    expect(familyOf("Pineapple Test")).toBe("other");
  });

  it("has_BW: everything but no backwall, a dismantled one and «Другие»", () => {
    expect(hasBackwall("Display L (10*9) POSI")).toBe(true);
    expect(hasBackwall("POG (18 slots)")).toBe(true);
    expect(hasBackwall("No BW")).toBe(false);
    expect(hasBackwall("Был демонтаж оборудования")).toBe(false);
    expect(hasBackwall("был демонтаж оборудования POG")).toBe(false);
    expect(hasBackwall("Другие")).toBe(false);
    expect(hasBackwall("")).toBe(false);
  });

  it("equipment class", () => {
    expect(equipmentClass("Display XL (12*10) POSI")).toBe("displayXL");
    expect(equipmentClass("Display L (10*10) MW")).toBe("displayL");
    expect(equipmentClass("Display M (6*9) POSI")).toBe("displayM");
    expect(equipmentClass("Display MOD (1*3) POSI")).toBe("displayMOD");
    expect(equipmentClass("Display C (10*6) DG")).toBe("displayC");
    expect(equipmentClass("Display S (10*2) MW")).toBe("displayS");
    expect(equipmentClass("POG по перечислению")).toBe("pog");
    expect(equipmentClass("No BW")).toBe("noBW");
    expect(equipmentClass("Был демонтаж оборудования POG")).toBe("dismantled");
    expect(equipmentClass("Другие")).toBe("unknown");
  });

  it("grade: the known ones, else none", () => {
    expect(gradeOf("XL+")).toBe("XL+");
    expect(gradeOf(" xl ")).toBe("XL");
    expect(gradeOf("Другие")).toBeNull();
  });
});
