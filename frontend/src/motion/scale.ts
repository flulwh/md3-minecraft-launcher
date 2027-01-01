/** First-class scale motion tokens. CSS variables in unify/premium must match. */
export const scaleTokens = {
  enter: 0.96,
  page: 0.982,
  hover: 1.006,
  press: 0.981,
  controlHover: 1.016,
  controlPress: 0.946,
  chipPress: 0.965,
  iconPress: 0.91,
  followPx: 3,
} as const;

export type ScaleToken = keyof typeof scaleTokens;
