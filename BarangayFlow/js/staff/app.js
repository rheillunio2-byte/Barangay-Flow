// Who is using the staff workspace.
export const staff = { profile: null };
export const myId = () => staff.profile.id;
export const myRole = () => staff.profile.role;
export const hasRole = (...roles) => roles.includes(staff.profile.role);
