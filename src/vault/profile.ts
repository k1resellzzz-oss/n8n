import fs from "node:fs";
import path from "node:path";

const PROFILE_REL = "01 - Me/Profile/About Me.md";

const TEMPLATE = `---
title: About Me
category: Personal
type: Profile
importance: CRITICAL
status: user-provided
created: "{{now}}"
updated: "{{now}}"
tags: [profile, identity]
links: []
history:
  - date: "{{now}}"
    change: "Created empty profile skeleton"
---

## Identity
- Name:
- Preferred name:
- Age:
- Background:

## Interests
(technology, AI, business, sports, content creation, other)

## Goals
### Current goals
### Long-term goals

## Preferences
- Communication style:
- Favorite things:
- Things I dislike:
- How I want JARVIS to respond:

## Skills
- Current skills:
- Skills I'm learning:
- Skills I want to develop:

## Important People

_This profile is built up over time from what I actually tell JARVIS. JARVIS
never invents facts here - every line is either "confirmed" (I said it
directly) or explicitly marked otherwise in a linked note's frontmatter._
`;

export function ensureAboutMeProfile(vaultPath: string): string {
  const full = path.join(vaultPath, PROFILE_REL);
  if (fs.existsSync(full)) return full;
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(full, TEMPLATE.replaceAll("{{now}}", now), "utf8");
  return full;
}
