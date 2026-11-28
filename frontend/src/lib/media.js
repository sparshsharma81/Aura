/** Normalizes a post's media: new posts have `media[]`, older ones only `image`. */
export const postMedia = (post) =>
  post?.media?.length ? post.media : post?.image ? [{ type: 'image', url: post.image }] : [];
