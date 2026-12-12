// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Phosphor icons under the names the pages use, duotone for places and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiArrowCounterClockwise,
  PiArrowDown,
  PiArrowSquareOut,
  PiArrowUp,
  PiArrowsClockwise,
  PiArrowsLeftRight,
  PiBracketsCurly,
  PiBuildings,
  PiCamera,
  PiCaretDown,
  PiCaretLeft,
  PiCaretRight,
  PiCaretUp,
  PiCheck,
  PiCheckCircleDuotone,
  PiCopy,
  PiDotsSixVertical,
  PiEye,
  PiCornersOut,
  PiMinus,
  PiDownloadSimple,
  PiFileText,
  PiFolderSimple,
  PiFolderSimplePlus,
  PiGlobe,
  PiGraphDuotone,
  PiInfoFill,
  PiWarningCircle,
  PiLink,
  PiList,
  PiKeyDuotone,
  PiLockSimple,
  PiMagnifyingGlass,
  PiPencilSimple,
  PiPlay,
  PiPlus,
  PiPushPin,
  PiPushPinSlash,
  PiSignOut,
  PiStackDuotone,
  PiTrash,
  PiUploadSimple,
  PiX,
  PiXCircleDuotone,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const ArrowUp = icon(PiArrowUp);
export const Braces = icon(PiBracketsCurly);
export const Camera = icon(PiCamera);
export const Check = icon(PiCheck);
export const Pin = icon(PiPushPin);
export const PinOff = icon(PiPushPinSlash);
export const ChevronDown = icon(PiCaretDown);
export const ChevronLeft = icon(PiCaretLeft);
export const ChevronRight = icon(PiCaretRight);
export const ChevronUp = icon(PiCaretUp);
export const CircleCheck = icon(PiCheckCircleDuotone);
export const CircleX = icon(PiXCircleDuotone);
export const Copy = icon(PiCopy);
export const Database = icon(PiStackDuotone);
export const Download = icon(PiDownloadSimple);
export const Eye = icon(PiEye);
export const Fit = icon(PiCornersOut);
export const Minus = icon(PiMinus);
export const ExternalLink = icon(PiArrowSquareOut);
export const FileText = icon(PiFileText);
export const Folder = icon(PiFolderSimple);
export const FolderPlus = icon(PiFolderSimplePlus);
export const Globe = icon(PiGlobe);
export const GripVertical = icon(PiDotsSixVertical);
export const Info = icon(PiInfoFill);
export const AlertCircle = icon(PiWarningCircle);
export const Menu2 = icon(PiList);
export const KeyRound = icon(PiKeyDuotone);
export const Link = icon(PiLink);
export const Lock = icon(PiLockSimple);
export const LogOut = icon(PiSignOut);
export const Network = icon(PiGraphDuotone);
export const Pencil = icon(PiPencilSimple);
export const Play = icon(PiPlay);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const Switch = icon(PiArrowsLeftRight);
export const RotateCcw = icon(PiArrowCounterClockwise);
export const Search = icon(PiMagnifyingGlass);
export const Trash = icon(PiTrash);
export const Buildings = icon(PiBuildings);
export const Upload = icon(PiUploadSimple);
export const X = icon(PiX);
