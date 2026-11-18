# Changelog

What each stage of the game added, newest first.

## 2026-11-18 — Island, terrain and camera

- Project set up: Vite, TypeScript, Three.js, Vitest, and a Capacitor shell for Android
- The rules kept apart from the drawing, with a fixed time step and a seeded random generator: one seed always gives the same game
- Islands generated from a seed, with hills, rivers, forest, rock and shore
- A camera for mouse and touch, and picking a tile with a click or a tap
