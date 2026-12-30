/*
 * Import this before anything that asks for today: the clock then stands at
 * noon on the day the model lists were read, so "the last 60 days" are the
 * same days whenever the test runs.
 */
import { vi } from "vitest";
import { readAt } from "../src/front/data.json";

vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${readAt}T12:00:00`) });
