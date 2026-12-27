import {
  resolveLabelTextPresentation,
  resolveLabelUnderline,
} from "@/domain/nodes/labelTextStyle";
import {
  resolveLearnLabelDisplay,
  type LearnLabelDisplayContext,
} from "@/domain/map/mapLearnMode";
import {
  getNodeIconCenterX,
  NODE_ICON_DISPLAY_SIZE_PX,
} from "@/domain/nodes/nodeIcon";
import { getNodeLabelCenterOffset } from "@/domain/nodes/nodeIllustration";
import {
  NODE_LABEL_HORIZONTAL_PADDING,
  ellipsizeWrappedLabel,
  nodeLabelContentHeightBudget,
} from "@/domain/nodes/nodeLabelLayout";
import { NODE_LABEL_FILL } from "@/services/pixi/nodeColors";
import type { PixiConstructors } from "@/services/pixi/pixiTypes";
import type { Node } from "@/types/node";
import type { Graphics, Text } from "pixi.js";

const NODE_LABEL_UNDERLINE_STROKE_WIDTH = 1;
const NODE_LABEL_UNDERLINE_GAP = 1;

export function createNodeLabelText(
  constructors: PixiConstructors,
  node: Node,
  learnDisplay: LearnLabelDisplayContext,
): Text {
  const { text, realLabelForWidth } = resolveLearnLabelDisplay(node, learnDisplay);
  const presentation = resolveLabelTextPresentation(node);
  const contentWidth = node.width - NODE_LABEL_HORIZONTAL_PADDING;
  const maxContentHeight = nodeLabelContentHeightBudget(node);
  const ellipsizeInput = {
    fontSize: presentation.fontSize,
    contentWidth,
    maxContentHeight,
  };
  // 表示文字列は Node に保存せず都度導出。domain wrap を正本とし Pixi wordWrap は使わない
  const { text: displayText } = ellipsizeWrappedLabel({ text, ...ellipsizeInput });
  const style = {
    fontSize: presentation.fontSize,
    fontWeight: presentation.fontWeight,
    fill: NODE_LABEL_FILL,
    wordWrap: false,
    align: "center" as const,
  };
  const labelText = new constructors.Text({ text: displayText, style });
  if (text !== realLabelForWidth) {
    const { text: measureDisplay } = ellipsizeWrappedLabel({
      text: realLabelForWidth,
      ...ellipsizeInput,
    });
    const measureText = new constructors.Text({
      text: measureDisplay,
      style,
    });
    labelText.width = measureText.width;
  }
  labelText.anchor.set(0.5);
  labelText.x = node.x + node.width / 2;
  labelText.y = node.y + getNodeLabelCenterOffset(node);
  return labelText;
}

export function createNodeIconText(
  constructors: PixiConstructors,
  node: Node,
  labelText: Text,
): Text | null {
  if (node.icon === undefined) return null;
  const icon = new constructors.Text({
    text: node.icon,
    style: {
      fontSize: NODE_ICON_DISPLAY_SIZE_PX,
      fill: NODE_LABEL_FILL,
    },
  });
  icon.anchor.set(0.5);
  icon.x = getNodeIconCenterX(labelText.x, labelText.width);
  icon.y = labelText.y;
  return icon;
}

export function createNodeLabelUnderline(
  constructors: PixiConstructors,
  node: Node,
  text: Text,
): Graphics | null {
  if (!resolveLabelUnderline(node)) return null;
  const underline = new constructors.Graphics();
  const y = text.y + text.height / 2 + NODE_LABEL_UNDERLINE_GAP;
  underline
    .moveTo(text.x - text.width / 2, y)
    .lineTo(text.x + text.width / 2, y)
    .stroke({ width: NODE_LABEL_UNDERLINE_STROKE_WIDTH, color: NODE_LABEL_FILL });
  return underline;
}
