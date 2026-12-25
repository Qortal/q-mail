/** One big avatar, or two overlapping ones for a group. Decorative: the name is always next to it. */
import { Box } from "@mui/material";
import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import { AvatarWrapper } from "../MailTable";

export function ConversationAvatar({ participants, ownName, size }: { participants: string[]; ownName: string; size: number }) {
  const names = participants.length ? participants : [ownName];
  if (names.length === 1) {
    return (
      <Box aria-hidden sx={{ flexShrink: 0, display: "flex", width: size, height: size }}>
        {names[0] ? <AvatarWrapper user={names[0]} height={`${size}px`} /> : <PersonOutlinedIcon sx={{ fontSize: size }} />}
      </Box>
    );
  }
  const small = Math.round(size * 0.7);
  return (
    <Box aria-hidden sx={{ flexShrink: 0, position: "relative", width: size, height: size }}>
      <Box sx={{ position: "absolute", top: 0, right: 0 }}>
        <AvatarWrapper user={names[1]} height={`${small}px`} />
      </Box>
      <Box
        sx={theme => ({
          position: "absolute",
          bottom: 0,
          left: 0,
          borderRadius: "50%",
          // Lifts the front picture off the one behind it; soft-coloured
          // initials would show it through otherwise.
          backgroundColor: theme.palette.background.paper,
          boxShadow: `0 0 0 2px ${theme.palette.background.paper}`,
        })}
      >
        <AvatarWrapper user={names[0]} height={`${small}px`} />
      </Box>
    </Box>
  );
}
