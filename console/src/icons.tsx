// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Phosphor icons under the names the pages use, duotone for places, fill for objects and plain for actions; size is set once here.
import type { IconBaseProps, IconType } from 'react-icons';
import {
  PiUserPlus, PiArrowElbowDownLeft, PiCheckBold, PiInfoBold, PiArrowRight, PiStar, PiStarFill, PiLightning,
  PiArrowCounterClockwise, PiArrowDown, PiArrowSquareOut, PiArrowUp, PiArrowsClockwise, PiBracketsCurly, PiCamera, PiCaretDown,
  PiCaretRight, PiCaretLeft, PiCaretUp, PiCheck, PiCheckCircle, PiCheckCircleDuotone, PiInfo, PiWarning, PiCopy, PiDotsThree, PiColumns, PiDotsThreeVerticalBold,
  PiEye, PiEyeSlash, PiEnvelopeSimple, PiCornersOut, PiMinus, PiDownloadSimple, PiFileText, PiFolderSimple, PiFolderSimplePlus,
  PiInfoFill, PiWarningCircle, PiLink, PiList, PiMagnifyingGlass, PiPencilSimple, PiPlay, PiPlus, PiPushPin, PiPushPinSlash,
  PiSignOut, PiTrash, PiUploadSimple, PiX, PiXCircleDuotone, PiDatabaseFill, PiGlobeFill, PiKeyFill, PiLockFill,
} from 'react-icons/pi';

const icon = (Phosphor: IconType) => {
  const Icon = ({ size = 18, ...rest }: IconBaseProps) => <Phosphor aria-hidden="true" focusable="false" size={size} {...rest} />;
  return Icon;
};

export const ArrowDown = icon(PiArrowDown);
export const CheckBold = icon(PiCheckBold);
export const InfoMark = icon(PiInfoBold);
export const ArrowUp = icon(PiArrowUp);
export const Braces = icon(PiBracketsCurly);
export const Camera = icon(PiCamera);
export const Check = icon(PiCheck);
export const Pin = icon(PiPushPin);
export const PinOff = icon(PiPushPinSlash);
export const ChevronDown = icon(PiCaretDown);
export const ChevronRight = icon(PiCaretRight);
export const ChevronLeft = icon(PiCaretLeft);
export const ChevronUp = icon(PiCaretUp);
export const CircleCheck = icon(PiCheckCircleDuotone);
export const CircleX = icon(PiXCircleDuotone);
export const ArrowRight = icon(PiArrowRight);
export const Star = icon(PiStar);
export const StarFilled = icon(PiStarFill);
export const Copy = icon(PiCopy);
export const Database = icon(PiDatabaseFill);
export const Download = icon(PiDownloadSimple);
export const Eye = icon(PiEye);
export const EyeOff = icon(PiEyeSlash);
export const Mail = icon(PiEnvelopeSimple);
export const EnterKey = icon(PiArrowElbowDownLeft);
export const Fit = icon(PiCornersOut);
export const Minus = icon(PiMinus);
export const ExternalLink = icon(PiArrowSquareOut);
export const FileText = icon(PiFileText);
export const Folder = icon(PiFolderSimple);
export const FolderPlus = icon(PiFolderSimplePlus);
export const Globe = icon(PiGlobeFill);
export const MoreHorizontal = icon(PiDotsThree);
export const MoreVertical = icon(PiDotsThreeVerticalBold);
export const Columns = icon(PiColumns);
export const Info = icon(PiInfoFill);
export const AlertCircle = icon(PiWarningCircle);
// The four notice icons: outlined, one shape per tone, the colour comes from the tone
export const NoticeSuccess = icon(PiCheckCircle);
export const NoticeInfo = icon(PiInfo);
export const NoticeWarning = icon(PiWarning);
export const NoticeError = icon(PiWarningCircle);
export const Menu2 = icon(PiList);
export const KeyRound = icon(PiKeyFill);
export const Lightning = icon(PiLightning);
export const Link = icon(PiLink);
export const Lock = icon(PiLockFill);
export const LogOut = icon(PiSignOut);
export const Pencil = icon(PiPencilSimple);
export const Play = icon(PiPlay);
export const Plus = icon(PiPlus);
export const RefreshCw = icon(PiArrowsClockwise);
export const RotateCcw = icon(PiArrowCounterClockwise);
export const Search = icon(PiMagnifyingGlass);
export const Trash = icon(PiTrash);
export const Upload = icon(PiUploadSimple);
export const X = icon(PiX);
export const UserPlus = icon(PiUserPlus);
