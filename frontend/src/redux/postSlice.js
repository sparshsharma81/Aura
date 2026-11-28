import { createSlice } from '@reduxjs/toolkit';

const postSlice = createSlice({
  name: 'post',
  initialState: {
    posts: [],
    selectedPost: null,
    // Infinite-scroll state of the home feed.
    feedCursor: null,
    feedHasMore: true,
  },
  reducers: {
    setPosts: (state, action) => {
      state.posts = action.payload;
    },
    /** First page (replace) or next page (append, skipping duplicates). */
    receiveFeedPage: (state, action) => {
      const { posts = [], nextCursor = null, hasMore = false, append = false } = action.payload;
      if (append) {
        const known = new Set(state.posts.map((p) => String(p._id)));
        state.posts = [...state.posts, ...posts.filter((p) => !known.has(String(p._id)))];
      } else {
        state.posts = posts;
      }
      state.feedCursor = nextCursor;
      state.feedHasMore = hasMore;
    },
    /** Replaces one post everywhere it appears (after an edit, like, etc.). */
    updatePost: (state, action) => {
      const updated = action.payload;
      state.posts = state.posts.map((p) =>
        String(p._id) === String(updated._id) ? { ...p, ...updated } : p,
      );
      if (state.selectedPost && String(state.selectedPost._id) === String(updated._id)) {
        state.selectedPost = { ...state.selectedPost, ...updated };
      }
    },
    setSelectedPost: (state, action) => {
      state.selectedPost = action.payload;
    },
  },
});

export const { setPosts, receiveFeedPage, updatePost, setSelectedPost } = postSlice.actions;
export default postSlice.reducer;
