import { startAuthentication } from '@simplewebauthn/browser';
import React, { useEffect, useState } from 'react';
import { Input } from './ui/input';
import { Button } from './ui/button';
import axios from 'axios';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';
import { Fingerprint, Loader2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { setAuthUser } from '@/redux/authSlice';
import { getErrorMessage, isWebAuthnCancelled, passkeysSupported } from '@/lib/api';
import { API_URL } from '@/lib/config';

//after creating the redux store..we will use dispatch
const Login = () => {
  const [input, setInput] = useState({
    email: '',
    password: '',
  });
  const [loading, setLoading] = useState(false);
  const { user } = useSelector((store) => store.auth);
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const url = API_URL;

  const changeEventHandler = (e) => {
    setInput({ ...input, [e.target.name]: e.target.value });
  };

  const loginHandler = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      const res = await axios.post(`${url}/api/v1/user/login`, input, {
        headers: {
          'Content-Type': 'application/json',
        },
        withCredentials: true,
      });
      if (res.data.success) {
        dispatch(setAuthUser(res.data.user));
        navigate('/');
        toast.success(res.data.message);
        setInput({
          email: '',
          password: '',
        });
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Login failed'));
    } finally {
      setLoading(false);
    }
  };

  // Fingerprint / Face ID / device PIN. The device picks the passkey; no email needed.
  const passkeyLoginHandler = async () => {
    try {
      setLoading(true);
      const opts = { withCredentials: true };
      const { data } = await axios.post(`${url}/api/v1/user/passkeys/login/options`, {}, opts);
      const response = await startAuthentication({ optionsJSON: data.options });
      const res = await axios.post(`${url}/api/v1/user/passkeys/login/verify`, { response }, opts);
      if (res.data.success) {
        dispatch(setAuthUser(res.data.user));
        navigate('/');
        toast.success(res.data.message);
      }
    } catch (error) {
      if (!isWebAuthnCancelled(error)) toast.error(getErrorMessage(error, 'Passkey login failed'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) navigate('/');
  }, [user, navigate]);
  return (
    <div className="flex items-center min-h-[100dvh] w-full justify-center px-4 py-8">
      <form
        onSubmit={loginHandler}
        className="w-full max-w-sm shadow-lg rounded-lg flex flex-col gap-5 p-6 sm:p-8"
      >
        <div className="my-4">
          <img src="/aur3.png" alt="Aura Logo" className="w-40 h-30 mx-auto mb-2" />
          {/* <h1 className='text-center font-bold text-xl'>Aura++</h1> */}
          <p className="text-sm text-center">Login to see photos & videos from your friends</p>
        </div>
        <div>
          <span className="font-medium">Email</span>
          <Input
            type="email"
            name="email"
            value={input.email}
            onChange={changeEventHandler}
            className="focus-visible:ring-transparent my-2"
          />
        </div>
        <div>
          <span className="font-medium">Password</span>
          <Input
            type="password"
            name="password"
            value={input.password}
            onChange={changeEventHandler}
            className="focus-visible:ring-transparent my-2"
          />
        </div>
        {loading ? (
          <Button>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Please wait
          </Button>
        ) : (
          <Button type="submit">Login</Button>
        )}

        {passkeysSupported() && (
          <>
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span className="h-px flex-1 bg-gray-200" /> OR <span className="h-px flex-1 bg-gray-200" />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={passkeyLoginHandler}
              disabled={loading}
              data-testid="passkey-login"
            >
              <Fingerprint className="mr-2 h-4 w-4" />
              Login with fingerprint
            </Button>
          </>
        )}

        <span className="text-center">
          Don't have an account?{' '}
          <Link to="/signup" className="text-[#0095F6] font-semibold">
            Signup
          </Link>
        </span>
      </form>
    </div>
  );
};

export default Login;
