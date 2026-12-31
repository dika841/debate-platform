import type { Membership, RemoveMembershipInput } from "@app/api-contract";
import { APPLICATION_ERROR_CODE, ApplicationError } from "@app/shared";
import { assertRoomHost, loadRoom } from "#/modules/debate-room/application/room-access.ts";
import type { RoomRepository } from "#/modules/debate-room/application/ports/room-repository.ts";
import { assertMembershipOpen } from "../../domain/membership.ts";
import { toMembershipDto } from "../mappers/membership-mapper.ts";
import type { MembershipRepository } from "../ports/membership-repository.ts";

export type RemoveMemberDeps = {
	readonly rooms: RoomRepository;
	readonly memberships: MembershipRepository;
};

export const removeMember = async (
	deps: RemoveMemberDeps,
	actorId: string,
	input: RemoveMembershipInput,
): Promise<Membership> => {
	const found = await loadRoom(deps.rooms, input.roomId);
	assertRoomHost(found, actorId);
	assertMembershipOpen(found.room.assignmentFinalizedAt);

	const target = await deps.memberships.findById(input.membershipId);

	if (!target || target.membership.roomId !== input.roomId) {
		throw new ApplicationError(APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND, "Member not found");
	}

	const removed = await deps.memberships.leave(input.roomId, target.membership.userId);

	if (!removed) {
		throw new ApplicationError(APPLICATION_ERROR_CODE.RESOURCE_NOT_FOUND, "Member not found");
	}

	return toMembershipDto(target);
};
