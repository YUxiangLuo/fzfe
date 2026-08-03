export function buildUserDeletionWarning(roles: string[]): string {
    const normalizedRoles = new Set(roles.map((role) => role.toLowerCase()));
    const consequences: string[] = [];

    if (normalizedRoles.has("teacher")) {
        consequences.push("教师名下的班级及班级成员关系、配置也会被删除");
    }
    if (normalizedRoles.has("student")) {
        consequences.push("学生的实验、报告和成绩等关联记录也会被删除");
    }
    if (normalizedRoles.has("assistant")) {
        consequences.push("助教的全部班级分配也会被移除");
    }

    return consequences.length > 0 ? `注意：${consequences.join("；")}。` : "";
}

export function buildManualDeletionWarning(isActive: boolean): string {
    if (isActive) {
        return "该手册当前已启用；删除后学生端将暂时没有可用手册，直至启用其他手册。此操作不可恢复。";
    }
    return "确定要删除此实验手册吗？此操作不可恢复。";
}

export const DATASET_DELETION_WARNING =
    "删除后，相关行业、公司、产品及历史销量将不再供学生端使用，正在进行的实验可能无法继续。此操作不可恢复。";
