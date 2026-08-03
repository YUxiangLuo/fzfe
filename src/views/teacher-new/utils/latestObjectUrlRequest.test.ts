/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";
import {
    commitExportScopeChange,
    createLatestObjectUrlRequest,
} from "./latestObjectUrlRequest";

const originalRevokeObjectUrl = URL.revokeObjectURL;

afterEach(() => {
    URL.revokeObjectURL = originalRevokeObjectUrl;
});

describe("latestObjectUrlRequest", () => {
    it("aborts the previous class export and revokes its late Object URL", () => {
        const request = createLatestObjectUrlRequest();
        const publish = mock((_url: string) => {});
        const revoke = mock((_url: string) => {});
        URL.revokeObjectURL = revoke;

        const oldClass = request.begin();
        const currentClass = request.begin();

        expect(oldClass.signal.aborted).toBeTrue();
        expect(request.publish(oldClass, "blob:stale", publish)).toBeFalse();
        expect(revoke).toHaveBeenCalledWith("blob:stale");
        expect(publish).not.toHaveBeenCalled();

        expect(request.publish(currentClass, "blob:current", publish)).toBeTrue();
        expect(publish).toHaveBeenCalledWith("blob:current");
    });

    it("invalidates an in-flight export when report status changes", () => {
        const request = createLatestObjectUrlRequest();
        const ticket = request.begin();

        request.invalidate();

        expect(ticket.signal.aborted).toBeTrue();
        expect(request.isCurrent(ticket)).toBeFalse();
        expect(request.finish(ticket)).toBeFalse();
    });

    it("invalidates synchronously before committing a term or class change", () => {
        const request = createLatestObjectUrlRequest();
        const ticket = request.begin();
        const order: string[] = [];
        let selectedClass = "old-class";

        commitExportScopeChange(
            "new-class",
            () => {
                order.push("invalidate");
                request.invalidate();
            },
            (value) => {
                order.push("commit");
                expect(ticket.signal.aborted).toBeTrue();
                selectedClass = value;
            },
        );

        expect(order).toEqual(["invalidate", "commit"]);
        expect(selectedClass).toBe("new-class");
        expect(request.isCurrent(ticket)).toBeFalse();
    });
});
