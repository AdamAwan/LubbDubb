import type { IslandPlan, TownPlan } from './plan.js';

// → docs/spec/robot-town.md#the-page

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Camera {
  /** How much bigger than itself the town is drawn. */
  scale: number;
  /** Where the town's own (0, 0) falls on the canvas. */
  x: number;
  y: number;
  /** The canvas may be wider than the stage, which then scrolls. */
  width: number;
  height: number;
}

/** Narrower than this, the islands stack. */
export const NARROW = 720;

const CLOSEST = 1.9;
/** On a phone an island is drawn at least this big, and scrolls sideways, so a robot is big enough to press. */
const READABLE = 0.74;

const aim = (box: Box, scale: number, stage: { width: number; height: number }): Camera => {
  const width = Math.max(stage.width, box.width * scale);
  const height = Math.max(stage.height, box.height * scale);
  return {
    scale,
    x: width / 2 - (box.x + box.width / 2) * scale,
    y: height / 2 - (box.y + box.height / 2) * scale,
    width,
    height,
  };
};

const fit = (box: Box, stage: { width: number; height: number }): number =>
  Math.min(stage.width / box.width, stage.height / box.height);

const ROOFS = 235;
const NAME = { wide: 155, narrow: 190 };

/** What an island takes up: its coast, and the roofs standing above it. */
const around = ({ at, ground: { bounds } }: IslandPlan): Box => {
  const top = Math.min(bounds.y, -at.ry * 0.9 - ROOFS);
  return { x: at.x + bounds.x, y: at.y + top, width: bounds.width, height: bounds.y + bounds.height - top };
};

const allOf = (plan: TownPlan, name: number): Box => {
  const boxes = plan.islands.map(around);
  const [left, top] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))];
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + name;
  return { x: left, y: top, width: right - left, height: bottom - top };
};

export function cameraOn(
  plan: TownPlan,
  inside: IslandPlan | null,
  stage: { width: number; height: number },
  narrow: boolean,
): Camera {
  if (inside !== null) {
    const box = around(inside);
    const scale = Math.min(CLOSEST, narrow ? Math.max(READABLE, stage.width / box.width) : fit(box, stage));
    return aim(box, scale, narrow ? { width: stage.width, height: 0 } : stage);
  }
  const whole = allOf(plan, narrow ? NAME.narrow : NAME.wide);
  return narrow
    ? aim(whole, stage.width / whole.width, { width: stage.width, height: 0 })
    : aim(whole, fit(whole, stage), stage);
}
