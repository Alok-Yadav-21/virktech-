// Connects api.js (which needs a password before a delete) to the box that asks for it.
let show = null
export const onPasswordNeeded = (handler) => { show = handler; return () => { show = null } }
export const askPassword = () => new Promise((resolve) => (show ? show(resolve) : resolve(null)))
