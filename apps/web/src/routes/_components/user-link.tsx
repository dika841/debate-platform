import { Link } from "@tanstack/react-router";

type HandleStyle = "parens" | "space" | "none";

type UserLinkProps = {
	readonly username: string | null;
	readonly displayName: string;
	readonly handle?: HandleStyle;
};

export const UserLink = ({ username, displayName, handle = "parens" }: UserLinkProps) => {
	if (!username) {
		return <>{displayName}</>;
	}

	return (
		<>
			<Link to="/users/$username" params={{ username }} className="hover:underline">
				{displayName}
			</Link>
			{handle === "parens" ? (
				<span className="text-muted-foreground">
					{" ("}@
					<Link to="/users/$username" params={{ username }} className="hover:underline">
						{username}
					</Link>
					{")"}
				</span>
			) : handle === "space" ? (
				<span className="text-muted-foreground">
					{" @"}
					<Link to="/users/$username" params={{ username }} className="hover:underline">
						{username}
					</Link>
				</span>
			) : null}
		</>
	);
};
