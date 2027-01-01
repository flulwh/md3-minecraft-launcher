import { stepSpring, type SpringConfig } from "@usefluid/motion";

const REST_X = 0.001;
const REST_V = 0.01;

/** Spring whose frequency/damping can change mid-flight for lead/trail pills. */
export type FlowSpring = {
  value: number;
  velocity: number;
  target: number;
  config: SpringConfig;
  step(dt: number): boolean;
  jump(value: number): void;
};

export function createFlowSpring(initial: number, config: SpringConfig): FlowSpring {
  const spring: FlowSpring = {
    value: initial,
    velocity: 0,
    target: initial,
    config,
    step(dt) {
      const next = stepSpring(spring.value, spring.velocity, spring.target, spring.config.w, spring.config.z, dt);
      spring.value = next.x;
      spring.velocity = next.v;
      if (Math.abs(next.x - spring.target) < REST_X && Math.abs(next.v) < REST_V) {
        spring.value = spring.target;
        spring.velocity = 0;
        return false;
      }
      return true;
    },
    jump(value) {
      spring.value = spring.target = value;
      spring.velocity = 0;
    },
  };
  return spring;
}

export const FLOW_LEAD = { w: 30, z: 0.82 } as const;
export const FLOW_TRAIL = { w: 16, z: 0.8 } as const;
