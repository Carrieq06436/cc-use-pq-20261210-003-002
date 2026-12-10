// 织样原图矩阵坐标到展示画面比例位置的换算，浏览器与服务端共用。
// 访客视图只需原图矩阵尺寸，不引用完整目录，保持首屏脚本体积。
export const motifFrames = Object.freeze({
  brook: Object.freeze({ width: 8, height: 8 }),
  mulberry: Object.freeze({ width: 7, height: 7 }),
  lantern: Object.freeze({ width: 6, height: 6 }),
  reed: Object.freeze({ width: 7, height: 6 }),
  cloud: Object.freeze({ width: 6, height: 6 }),
  granary: Object.freeze({ width: 6, height: 6 }),
});

export function matrixBounds(motif) {
  return { width: motif.repeat[0].length, height: motif.repeat.length };
}

export function mapRegion(rect, angle, motif) {
  const { width, height } = motifFrames[motif.id] ?? motif;
  const u0 = rect.x / width, u1 = (rect.x + rect.w) / width;
  const v0 = rect.y / height, v1 = (rect.y + rect.h) / height;
  if (angle === 90) {
    return { left: 1 - v1, top: u0, width: v1 - v0, height: u1 - u0 };
  }
  return { left: u0, top: v0, width: u1 - u0, height: v1 - v0 };
}
