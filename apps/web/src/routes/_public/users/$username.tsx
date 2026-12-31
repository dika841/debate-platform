import type { PublicProfile } from "@app/api-contract";
import { Badge } from "@app/components/ui/badge";
import { Button } from "@app/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@app/components/ui/card";
import { EXECUTION, PROFILE, ROOM } from "@app/messages";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
	useInfinitePublicArguments,
	useInfinitePublicHostedRooms,
	useInfinitePublicJoinedRooms,
	usePublicProfile,
} from "@/libs/api/queries.ts";
import { useSession } from "@/libs/auth/use-session.ts";
import { formatDateTime } from "@/libs/format.ts";
import { RoomStatusBadge } from "@/routes/_components/room-status-badge.tsx";

export const Route = createFileRoute("/_public/users/$username")({
	component: PublicProfilePage,
});

const initialsFor = (name: string): string =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase() ?? "")
		.join("");

const teamVariant = (team: "PRO" | "CONTRA") => (team === "PRO" ? "default" : "secondary");

function ProfileHeader({ profile }: { readonly profile: PublicProfile }) {
	const session = useSession();
	const isOwn = session?.userId === profile.id;

	return (
		<Card>
			<CardContent className="flex flex-col gap-5 sm:flex-row sm:items-start">
				{profile.avatarUrl ? (
					<img
						src={profile.avatarUrl}
						alt=""
						className="size-20 shrink-0 rounded-full border object-cover"
					/>
				) : (
					<div className="grid size-20 shrink-0 place-items-center rounded-full border bg-muted font-display text-2xl font-semibold text-muted-foreground">
						{initialsFor(profile.displayName)}
					</div>
				)}
				<div className="min-w-0 flex-1 space-y-2">
					<div className="flex flex-wrap items-start justify-between gap-3">
						<div className="space-y-1">
							<h1
								className="text-2xl font-semibold tracking-tight"
								data-testid="public-profile-name"
							>
								{profile.displayName}
							</h1>
							<p className="font-mono text-xs tracking-[0.12em] text-muted-foreground uppercase">
								@{profile.username}
							</p>
						</div>
						{isOwn ? (
							<Button size="sm" variant="outline" asChild>
								<Link to="/profile">{PROFILE.editProfile}</Link>
							</Button>
						) : null}
					</div>
					<p className="whitespace-pre-line text-sm text-muted-foreground">
						{profile.bio ?? PROFILE.noBio}
					</p>
					<p className="text-xs text-muted-foreground">
						{PROFILE.memberSince(formatDateTime(profile.joinedAt))}
					</p>
				</div>
			</CardContent>
		</Card>
	);
}

function ProfileStats({ profile }: { readonly profile: PublicProfile }) {
	return (
		<div className="grid gap-4 sm:grid-cols-3">
			<Card>
				<CardContent className="space-y-1">
					<p className="font-display text-3xl font-semibold" data-testid="profile-stat-hosted">
						{profile.stats.hosted}
					</p>
					<p className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
						{PROFILE.stats.hosted}
					</p>
				</CardContent>
			</Card>
			<Card>
				<CardContent className="space-y-1">
					<p className="font-display text-3xl font-semibold" data-testid="profile-stat-joined">
						{profile.stats.joined}
					</p>
					<p className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
						{PROFILE.stats.joined}
					</p>
				</CardContent>
			</Card>
			<Card>
				<CardContent className="space-y-1">
					<p className="font-display text-3xl font-semibold" data-testid="profile-stat-arguments">
						{profile.stats.arguments}
					</p>
					<p className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
						{PROFILE.stats.arguments}
					</p>
				</CardContent>
			</Card>
		</div>
	);
}

function HostedRooms({
	username,
	initial,
}: {
	readonly username: string;
	readonly initial: {
		readonly items: PublicProfile["hostedRooms"];
		readonly nextCursor: string | null;
	};
}) {
	const rooms = useInfinitePublicHostedRooms(username, initial);
	const items = rooms.data?.pages.flatMap((page) => page.items) ?? [];

	return (
		<Card>
			<CardHeader>
				<CardTitle>{PROFILE.hostedTitle}</CardTitle>
			</CardHeader>
			<CardContent>
				{items.length === 0 ? (
					<p className="text-sm text-muted-foreground">{PROFILE.hostedEmpty}</p>
				) : (
					<ul className="space-y-3">
						{items.map((room) => (
							<li
								key={room.id}
								className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border/70 p-3"
								data-testid="profile-hosted-room"
							>
								<div className="min-w-0 space-y-1">
									<Link
										to="/rooms/$roomId"
										params={{ roomId: room.id }}
										className="font-medium hover:underline"
									>
										{room.title}
									</Link>
									<p className="line-clamp-2 text-sm text-muted-foreground">{room.motion}</p>
								</div>
								<RoomStatusBadge status={room.status} />
							</li>
						))}
					</ul>
				)}
				{rooms.hasNextPage ? (
					<div className="mt-4 flex justify-center">
						<Button
							variant="outline"
							size="sm"
							disabled={rooms.isFetchingNextPage}
							onClick={() => void rooms.fetchNextPage()}
						>
							{rooms.isFetchingNextPage ? PROFILE.loadingMore : PROFILE.loadMore}
						</Button>
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

function JoinedRooms({
	username,
	initial,
}: {
	readonly username: string;
	readonly initial: {
		readonly items: PublicProfile["joinedRooms"];
		readonly nextCursor: string | null;
	};
}) {
	const rooms = useInfinitePublicJoinedRooms(username, initial);
	const items = rooms.data?.pages.flatMap((page) => page.items) ?? [];

	return (
		<Card>
			<CardHeader>
				<CardTitle>{PROFILE.joinedTitle}</CardTitle>
			</CardHeader>
			<CardContent>
				{items.length === 0 ? (
					<p className="text-sm text-muted-foreground">{PROFILE.joinedEmpty}</p>
				) : (
					<ul className="space-y-3">
						{items.map((room) => (
							<li
								key={room.id}
								className="space-y-2 rounded-md border border-border/70 p-3"
								data-testid="profile-joined-room"
							>
								<div className="flex flex-wrap items-start justify-between gap-3">
									<Link
										to="/rooms/$roomId"
										params={{ roomId: room.id }}
										className="font-medium hover:underline"
									>
										{room.title}
									</Link>
									<div className="flex flex-wrap gap-2">
										{room.team ? <Badge variant={teamVariant(room.team)}>{room.team}</Badge> : null}
										<Badge variant="outline">{room.role}</Badge>
										<RoomStatusBadge status={room.status} />
									</div>
								</div>
								<p className="line-clamp-2 text-sm text-muted-foreground">{room.motion}</p>
								<p className="text-xs text-muted-foreground">
									{PROFILE.joinedAt(formatDateTime(room.joinedAt))}
								</p>
							</li>
						))}
					</ul>
				)}
				{rooms.hasNextPage ? (
					<div className="mt-4 flex justify-center">
						<Button
							variant="outline"
							size="sm"
							disabled={rooms.isFetchingNextPage}
							onClick={() => void rooms.fetchNextPage()}
						>
							{rooms.isFetchingNextPage ? PROFILE.loadingMore : PROFILE.loadMore}
						</Button>
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

function RecentArguments({
	username,
	initial,
}: {
	readonly username: string;
	readonly initial: {
		readonly items: PublicProfile["arguments"];
		readonly nextCursor: string | null;
	};
}) {
	const argumentsQuery = useInfinitePublicArguments(username, initial);
	const items = argumentsQuery.data?.pages.flatMap((page) => page.items) ?? [];

	return (
		<Card>
			<CardHeader>
				<CardTitle>{PROFILE.argumentsTitle}</CardTitle>
			</CardHeader>
			<CardContent>
				{items.length === 0 ? (
					<p className="text-sm text-muted-foreground">{PROFILE.argumentsEmpty}</p>
				) : (
					<ul className="space-y-3">
						{items.map((argument) => (
							<li
								key={argument.id}
								className="space-y-2 rounded-md border border-border/70 p-3"
								data-testid="profile-argument"
							>
								<div className="flex flex-wrap items-center gap-2 text-sm">
									<Badge variant={teamVariant(argument.team)}>{argument.team}</Badge>
									<Link
										to="/rooms/$roomId"
										params={{ roomId: argument.room.id }}
										className="font-medium hover:underline"
									>
										{argument.room.title}
									</Link>
									<span className="text-xs text-muted-foreground">
										{EXECUTION.round(argument.roundNumber)}
									</span>
								</div>
								<p className="whitespace-pre-line text-sm text-muted-foreground">
									{argument.content}
								</p>
								<p className="text-xs text-muted-foreground">
									{PROFILE.submitted(formatDateTime(argument.submittedAt))}
								</p>
							</li>
						))}
					</ul>
				)}
				{argumentsQuery.hasNextPage ? (
					<div className="mt-4 flex justify-center">
						<Button
							variant="outline"
							size="sm"
							disabled={argumentsQuery.isFetchingNextPage}
							onClick={() => void argumentsQuery.fetchNextPage()}
						>
							{argumentsQuery.isFetchingNextPage ? PROFILE.loadingMore : PROFILE.loadMore}
						</Button>
					</div>
				) : null}
			</CardContent>
		</Card>
	);
}

function PublicProfilePage() {
	const { username } = Route.useParams();
	const profile = usePublicProfile(username);

	if (profile.isPending) {
		return <p className="text-sm text-muted-foreground">{PROFILE.loading}</p>;
	}

	if (profile.isError || !profile.data) {
		return (
			<Card className="max-w-2xl">
				<CardHeader>
					<CardTitle>{PROFILE.unavailable}</CardTitle>
					<CardDescription>{profile.error?.message ?? PROFILE.notFound}</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-wrap gap-2">
					<Button variant="outline" onClick={() => void profile.refetch()}>
						Try again
					</Button>
					<Button asChild>
						<Link to="/">{ROOM.backToExplore}</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}

	const data = profile.data;

	return (
		<div className="space-y-6">
			<ProfileHeader profile={data} />
			<ProfileStats profile={data} />
			<div className="grid gap-6 lg:grid-cols-2">
				<HostedRooms
					username={data.username}
					initial={{ items: data.hostedRooms, nextCursor: data.cursors.hostedRooms }}
				/>
				<JoinedRooms
					username={data.username}
					initial={{ items: data.joinedRooms, nextCursor: data.cursors.joinedRooms }}
				/>
			</div>
			<RecentArguments
				username={data.username}
				initial={{ items: data.arguments, nextCursor: data.cursors.arguments }}
			/>
		</div>
	);
}
