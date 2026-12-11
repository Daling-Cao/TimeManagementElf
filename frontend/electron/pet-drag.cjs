'use strict';
/**
 * 拖拽小猫的几何（纯函数，单元测试见 __tests__/pet-drag.test.cjs）。
 *
 * 拖拽由主进程按系统光标位置（screen.getCursorScreenPoint）移动窗口，而不是用页面上报的
 * screenX/screenY：窗口自己在动时，页面的 screenX 会按旧的窗口位置换算，每次差一两个像素，
 * 拖着拖着猫就慢慢“掉”出鼠标（在缩放比例不是 100% 的屏上尤其明显）。
 */

/**
 * 按下拖动的那一刻，记下光标相对猫中心的位置和窗口大小。
 * @param {{x:number,y:number,width:number,height:number}} bounds 窗口位置
 * @param {{x:number,y:number}} offset 猫中心 − 窗口中心（窗口被限制在一块屏里时不为 0）
 * @param {{x:number,y:number}} cursor 光标位置
 */
function grabFor(bounds, offset, cursor) {
  return {
    dx: cursor.x - (bounds.x + bounds.width / 2 + offset.x),
    dy: cursor.y - (bounds.y + bounds.height / 2 + offset.y),
    w: bounds.width,
    h: bounds.height,
  };
}

/**
 * 拖动中窗口该在的位置：猫中心 = 光标 − 抓取点，猫在窗口正中。
 * 窗口大小固定用按下时的大小（跨不同缩放比例的屏时 Windows 会改窗口尺寸）。
 */
function dragBounds(cursor, grab) {
  return {
    x: Math.round(cursor.x - grab.dx - grab.w / 2),
    y: Math.round(cursor.y - grab.dy - grab.h / 2),
    width: grab.w,
    height: grab.h,
  };
}

module.exports = { grabFor, dragBounds };
