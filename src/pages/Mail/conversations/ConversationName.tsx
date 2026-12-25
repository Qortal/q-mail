/** "Alice", "Alice, Bob +2" or "You", with copies of a name that hide characters struck through. */
import { Fragment } from "react";
import { conversationLabel } from "../../../conversations/participants";
import { NameText, spokenName } from "../../../components/common/NameText";

const SHOWN = 2;

/** The conversation's name for an aria-label. */
export const spokenConversation = (participants: string[]): string =>
  participants.length ? conversationLabel(participants.map(spokenName), SHOWN) : "Notes to yourself";

export function ConversationName({ participants, all = false }: { participants: string[]; all?: boolean }) {
  if (!participants.length) return <>Notes to yourself</>;
  const shown = all ? participants : participants.slice(0, SHOWN);
  const rest = participants.length - shown.length;
  return (
    <>
      {shown.map((name, index) => (
        <Fragment key={name}>
          {index > 0 && ", "}
          <NameText name={name} />
        </Fragment>
      ))}
      {rest > 0 && ` +${rest}`}
    </>
  );
}
