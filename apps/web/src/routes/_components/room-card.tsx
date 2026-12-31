import type { RoomListItem } from "@app/api-contract";
import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { ROOM } from "@app/messages";
import { Link } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import { match } from "ts-pattern";
import { useSetBookmark } from "@/libs/api/queries.ts";
import { useSession } from "@/libs/auth/use-session.ts";
import { RoomStatusBadge } from "@/routes/_components/room-status-badge.tsx";
import { UserLink } from "@/routes/_components/user-link.tsx";

const accentFor = (status: RoomListItem["status"]) =>
	match(status)
		.with("PUBLISHED", () => "border-t-primary/60")
		.with("IN_PROGRESS", () => "border-t-chart-2/70")
		.with("CANCELLED", () => "border-t-destructive/60")
		.with("COMPLETED", () => "border-t-muted-foreground/40")
		.otherwise(() => "border-t-border");

export const RoomCard = ({ room }: { room: RoomListItem }) => {
	const session = useSession();
	const bookmark = useSetBookmark();
	const authenticated = Boolean(session);
	const bookmarkLabel = room.isSaved ? ROOM.bookmarkRemove : ROOM.bookmarkAdd;

	return (
		<Card
			className={`h-full border-t-2 transition-all hover:-translate-y-0.5 hover:border-t-primary hover:shadow-[0_6px_0_-4px_rgba(35,32,26,0.18)] ${accentFor(room.status)}`}
		>
			<CardHeader className="space-y-2">
				<div className="flex items-start justify-between gap-3">
					<CardTitle className="text-xl leading-snug">
						<Link to="/rooms/$roomId" params={{ roomId: room.id }}>
							{room.title}
						</Link>
					</CardTitle>
					<div className="flex shrink-0 items-center gap-1">
						{authenticated && room.status !== "DRAFT" && room.status !== "CANCELLED" ? (
							<Button
								type="button"
								size="icon"
								variant="ghost"
								className="size-7"
								aria-label={bookmarkLabel}
								title={bookmarkLabel}
								disabled={bookmark.isPending && bookmark.variables?.roomId === room.id}
								onClick={() => void bookmark.mutate({ roomId: room.id, bookmarked: !room.isSaved })}
							>
								<Bookmark className={room.isSaved ? "fill-current" : undefined} />
							</Button>
						) : null}
						<RoomStatusBadge status={room.status} />
					</div>
				</div>
				<CardDescription className="line-clamp-2 text-sm leading-relaxed">
					{room.motion}
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-1.5 text-sm text-muted-foreground">
				<p className="flex flex-wrap items-baseline gap-x-1.5">
					<span className="font-mono text-[10px] tracking-[0.12em] uppercase">{ROOM.host}</span>
					<span className="text-xs text-foreground">
						<UserLink username={room.host.username} displayName={room.host.displayName} />
					</span>
				</p>
				<p className="font-mono text-[10px] tracking-[0.12em]">
					{ROOM.formatValue(room.teamSize, room.roundCount)}
				</p>
				<p className="font-mono text-[10px] tracking-[0.12em]">
					{ROOM.participants(room.participantCount, room.teamSize * 2)} ·{" "}
					{ROOM.spectators(room.spectatorCount)}
				</p>
			</CardContent>
		</Card>
	);
};
