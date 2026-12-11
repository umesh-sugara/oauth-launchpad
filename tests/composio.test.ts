import { describe, expect, it } from "vitest";
import { lookupComposio, parseManagedList } from "../lib/composio";

const MD = `# Managed OAuth apps

## Composio-managed OAuth available (3)

| Toolkit | Slug |
|---------|------|
| [GitHub](/toolkits/github.md) | \`GITHUB\` |
| [Google Calendar](/toolkits/googlecalendar.md) | \`GOOGLECALENDAR\` |
| [Slack](/toolkits/slack.md) | \`SLACK\` |

## Bring your own OAuth app (2)

| Toolkit | Slug |
|---------|------|
| [Xero](/toolkits/xero.md) | \`XERO\` |
| [Linkedin Ads](/toolkits/linkedin_ads.md) | \`LINKEDIN_ADS\` |
`;

describe("parseManagedList", () => {
  it("splits the two sections", () => {
    const list = parseManagedList(MD);
    expect(list.managed.map((t) => t.slug)).toEqual(["GITHUB", "GOOGLECALENDAR", "SLACK"]);
    expect(list.byo.map((t) => t.slug)).toEqual(["XERO", "LINKEDIN_ADS"]);
  });
});

describe("lookupComposio", () => {
  const list = parseManagedList(MD);

  it("finds a managed toolkit by name, case-insensitively", () => {
    expect(lookupComposio(list, "slack")).toMatchObject({ managed: "yes", toolkit: "SLACK" });
  });

  it("matches names with spaces against slugs without them", () => {
    expect(lookupComposio(list, "google calendar")).toMatchObject({ managed: "yes", toolkit: "GOOGLECALENDAR" });
  });

  it("accepts a website URL", () => {
    expect(lookupComposio(list, "https://www.xero.com/")).toMatchObject({ managed: "no", toolkit: "XERO" });
  });

  it("reports bring-your-own toolkits as not managed", () => {
    expect(lookupComposio(list, "LinkedIn Ads").managed).toBe("no");
  });

  it("returns unknown for apps not in the list", () => {
    expect(lookupComposio(list, "Zzqqx Corp")).toMatchObject({ managed: "unknown", toolkit: null });
  });
});
