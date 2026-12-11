import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const readFileAsDataURL = (file) => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
    };
    reader.readAsDataURL(file);
  });
};

/** Number of comments on a post: the API sends `commentCount`; older payloads embedded `comments`. */
export const commentCountOf = (post) => post?.commentCount ?? post?.comments?.length ?? 0;
