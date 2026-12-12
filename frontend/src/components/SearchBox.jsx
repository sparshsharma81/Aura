import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'sonner';

import useFollowToggle from '@/hooks/useFollowToggle';
import useSafetyActions from '@/hooks/useSafetyActions';
import { getErrorMessage } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { keys } from '@/lib/queryClient';

const SearchBox = ({ closeSearch }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [following, setFollowing] = useState({});
  const { user } = useSelector((store) => store.auth);
  const url = API_URL;
  const queryClient = useQueryClient();
  const toggleFollow = useFollowToggle();
  const { toggleBlock } = useSafetyActions();

  // People you blocked appear in search (marked), so you can find and unblock them.
  const unblock = async (person) => {
    const stillBlocked = await toggleBlock(person, { confirm: false });
    if (stillBlocked === false) {
      queryClient.invalidateQueries({ queryKey: ['user-search'] });
      setResults((list) => list.map((u) => (u._id === person._id ? { ...u, blockedByMe: false } : u)));
    }
  };

  // Debounced so typing sends one request, not one per keystroke; results are cached per query.
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const search = useQuery({
    queryKey: keys.search(debounced),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const res = await axios.get(`${url}/api/v1/user/search`, {
        params: { query: debounced },
        withCredentials: true,
        signal,
      });
      return res.data.users || [];
    },
  });
  const loading = search.isFetching && !search.isPlaceholderData ? true : query.trim() !== debounced;

  useEffect(() => {
    const users = search.data || [];
    setResults(users);
    setFollowing(Object.fromEntries(users.map((u) => [u._id, user?.following?.includes(u._id)])));
  }, [search.data, user]);

  const handleChange = (e) => setQuery(e.target.value);

  const handleFollow = async (targetUserId, username) => {
    try {
      const res = await toggleFollow(targetUserId, username);
      if (!res?.data?.success) return;
      setFollowing((prev) => ({ ...prev, [targetUserId]: res.data.type === 'followed' }));
      queryClient.invalidateQueries({ queryKey: ['user-search'] });
      toast.success(res.data.message);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Failed to update follow state'));
    }
  };

  return (
    <div className="relative w-full max-w-md mx-auto">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
        <Search size={20} />
      </span>
      <input
        type="text"
        value={query}
        onChange={handleChange}
        placeholder="Search users..."
        className="w-full pl-10 pr-4 py-2 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-400 bg-gray-50 transition"
      />
      {/* Results Dropdown */}
      <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-200 rounded-lg shadow-lg z-50 max-h-64 overflow-y-auto">
        {loading && <div className="p-4 text-center text-gray-500">Searching...</div>}
        {!loading && results.length === 0 && (
          <div className="p-4 text-center text-gray-500">No results found</div>
        )}
        {!loading &&
          results.map((userResult) => (
            <div
              key={userResult._id}
              className="flex items-center gap-3 px-4 py-2 hover:bg-gray-100 transition"
            >
              <Link to={`/profile/${userResult._id}`} onClick={closeSearch}>
                <img
                  src={userResult.profilePicture || '/profile.jpeg'}
                  alt="profile"
                  className="w-8 h-8 rounded-full object-cover"
                />
              </Link>
              <div className="flex-1 min-w-0">
                <Link to={`/profile/${userResult._id}`} onClick={closeSearch}>
                  <div className="font-semibold truncate">{userResult.username}</div>
                </Link>
                <div className="text-xs text-gray-500 truncate">{userResult.bio}</div>
              </div>
              {userResult.blockedByMe ? (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-red-600 font-semibold">Blocked</span>
                  <button
                    onClick={() => unblock(userResult)}
                    className="px-3 py-1 text-xs rounded font-semibold bg-gray-200 text-gray-700 hover:bg-gray-300"
                  >
                    Unblock
                  </button>
                </div>
              ) : (
                userResult._id !== user?._id && (
                  <button
                    onClick={() => handleFollow(userResult._id, userResult.username)}
                    className={`px-3 py-1 text-xs rounded font-semibold transition ${
                      following[userResult._id]
                        ? 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                        : 'bg-blue-500 text-white hover:bg-blue-600'
                    }`}
                  >
                    {following[userResult._id] ? 'Unfollow' : 'Follow'}
                  </button>
                )
              )}
            </div>
          ))}
      </div>
    </div>
  );
};

export default SearchBox;
