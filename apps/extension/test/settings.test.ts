import { afterEach, expect, test, vi } from "vitest";
import { CLOUD_SERVER, loadSettings, normalizeServerUrl } from "../src/shared/settings";
import { defaultExtFeatures } from "@minerador/core";

afterEach(() => vi.unstubAllGlobals());

test("uses the cloud for installations with the old default and keeps explicitly selected local servers", async () => {
  const serverUrl = "http://127.0.0.1:5177";
  const get = vi.fn().mockResolvedValueOnce({ serverUrl }).mockResolvedValueOnce({ serverUrl, serverSelected: true });
  vi.stubGlobal("chrome", { storage: { local: { get } } });
  expect((await loadSettings()).serverUrl).toBe(CLOUD_SERVER);
  expect((await loadSettings()).serverUrl).toBe(serverUrl);
});

test("only accepts the official HTTPS origin and loopback", () => {
  expect(normalizeServerUrl(CLOUD_SERVER + "/#/descoberta")).toBe(CLOUD_SERVER);
  expect(normalizeServerUrl("http://localhost:5177")).toBe("http://localhost:5177");
  expect(normalizeServerUrl(CLOUD_SERVER + ".example.com")).toBeNull();
  expect(normalizeServerUrl(CLOUD_SERVER.replace("https:", "http:"))).toBeNull();
  expect(normalizeServerUrl("https://user:password@localhost")).toBeNull();
});

test("migrates the old checkboxes into the shared feature list", async () => {
  const get = vi.fn().mockResolvedValueOnce({ badges: false, watchPanel: false, hideShorts: true, autoMeasure: true }).mockResolvedValueOnce({});
  vi.stubGlobal("chrome", { storage: { local: { get } } });
  const old = await loadSettings();
  expect(old.features).toMatchObject({ outlierScore: false, viewsPerHour: false, subsCount: false, transcript: false, copyTitle: false, hideShorts: true, autoMeasure: true, channelAnalytics: true });
  expect(old).toMatchObject({ badges: false, watchPanel: false, channelPanel: true, hideShorts: true, autoMeasure: true });
  const fresh = await loadSettings();
  expect(fresh).toMatchObject({ badges: true, watchPanel: true, filters: true, hideShorts: false, autoMeasure: false, passiveCapture: true });
  expect(fresh.features.monetization).toBe(true);
});

test("features from storage turn panel blocks on and off together", async () => {
  const get = vi.fn().mockResolvedValue({ features: { ...defaultExtFeatures(), videoAnalytics: false, transcript: false, similarVideos: false, swipeFile: false,
    copyTitle: false, saveThumbnail: false, shortsAnalytics: false, monetization: true, commentFilter: false, commentAnalyzer: false, communityActions: false,
    timelineTools: false, videoCardShot: false, performanceShot: false, sponsorship: false } });
  vi.stubGlobal("chrome", { storage: { local: { get } } });
  const s = await loadSettings();
  expect(s.watchPanel).toBe(false);
  expect(s.features.monetization).toBe(true);
  expect(s.channelPanel).toBe(true);
});
