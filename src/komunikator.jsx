
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "./supabaseClient";
import './style.css'

function MainIndex() {
    const navigate = useNavigate();

    const [user, setUser] = useState(null);
    const [username, setUsername] = useState("");

    const [friends, setFriends] = useState([]);
    const [selectedFriend, setSelectedFriend] = useState(null);

    const [messages, setMessages] = useState([]);
    const [message, setMessage] = useState("");

    const [showAddFriend, setShowAddFriend] = useState(false);
    const [friendUsername, setFriendUsername] = useState("");
    const [friendError, setFriendError] = useState("");
    const [friendSuccess, setFriendSuccess] = useState("");

    // Pobieranie uzytkownika
    useEffect(() => {
        async function getUser() {
            const { data } = await supabase.auth.getUser();

            if (!data.user) {
                navigate("/login");
                return;
            }

            setUser(data.user);

            const { data: profile } = await supabase
                .from("profiles")
                .select("username")
                .eq("id", data.user.id)
                .single();

            if (profile) {
                setUsername(profile.username);
            }
        }

        getUser();
    }, [navigate]);

    // Pobieranie znajomych
    async function loadFriends() {
        const { data } = await supabase.auth.getUser();

        if (!data.user) return;

        const userId = data.user.id;

        const { data: relations, error } = await supabase
            .from("friends")
            .select("*")
            .or(`user_id.eq.${userId},friend_id.eq.${userId}`);

        if (error) {
            console.log(error);
            return;
        }

        const friendIds = relations.map(friend => {
            if (friend.user_id === userId) {
                return friend.friend_id;
            }

            return friend.user_id;
        });

        if (friendIds.length === 0) {
            setFriends([]);
            return;
        }

        const { data: profiles, error: profileError } = await supabase
            .from("profiles")
            .select("id, username")
            .in("id", friendIds);

        if (profileError) {
            console.log(profileError);
            return;
        }

        setFriends(profiles || []);
    }

    useEffect(() => {
        if (user) {
            loadFriends();
        }
    }, [user]);

    // Dodawanie znaj
    async function handleAddFriend(e) {
        e.preventDefault();

        setFriendError("");
        setFriendSuccess("");

        if (friendUsername.trim() === "") {
            setFriendError("Wpisz nazwę użytkownika.");
            return;
        }

        const { data: profile } = await supabase
            .from("profiles")
            .select("id, username")
            .ilike("username", friendUsername.trim())
            .maybeSingle();

        if (!profile) {
            setFriendError("Nie znaleziono użytkownika.");
            return;
        }

        if (profile.id === user.id) {
            setFriendError("Nie możesz dodać samego siebie.");
            return;
        }

        const { data: existing } = await supabase
            .from("friends")
            .select("id")
            .or(
                `and(user_id.eq.${user.id},friend_id.eq.${profile.id}),and(user_id.eq.${profile.id},friend_id.eq.${user.id})`
            )
            .maybeSingle();

        if (existing) {
            setFriendError("Ten użytkownik jest już znajomym.");
            return;
        }

        const { error } = await supabase
            .from("friends")
            .insert({
                user_id: user.id,
                friend_id: profile.id
            });

        if (error) {
            console.log(error);
            setFriendError("Nie udało się dodać znajomego.");
            return;
        }

        setFriendSuccess("Dodano znajomego!");
        setFriendUsername("");

        loadFriends();
    }

    // Pobieranie wiadomości
    useEffect(() => {
        if (!user || !selectedFriend) {
            setMessages([]);
            return;
        }

        async function loadMessages() {
            const { data, error } = await supabase
                .from("messages")
                .select("*")
                .or(
                    `and(sender_id.eq.${user.id},recipient_id.eq.${selectedFriend.id}),and(sender_id.eq.${selectedFriend.id},recipient_id.eq.${user.id})`
                )
                .order("created_at", { ascending: true });

            if (error) {
                console.log(error);
            } else {
                setMessages(data || []);
            }
        }

        loadMessages();

        // Odbieranie wiadomosci
        const channel = supabase
            .channel("wiadomosci")
            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "messages"
                },
                (payload) => {
                    const newMessage = payload.new;

                    if (
                        (newMessage.sender_id === user.id &&
                         newMessage.recipient_id === selectedFriend.id) ||
                        (newMessage.sender_id === selectedFriend.id &&
                         newMessage.recipient_id === user.id)
                    ) {
                        setMessages(prev => {
                            if (prev.some(m => m.id === newMessage.id)) {
                                return prev;
                            }

                            return [...prev, newMessage].sort(
                                (a, b) =>
                                    new Date(a.created_at) -
                                    new Date(b.created_at)
                            );
                        });
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };

    }, [user, selectedFriend]);

    // Wysylanie wiadomosci
    async function handleSend(e) {
        e.preventDefault();

        if (message.trim() === "") return;

        const { data, error } = await supabase
            .from("messages")
            .insert({
                sender_id: user.id,
                recipient_id: selectedFriend.id,
                content: message.trim()
            })
            .select()
            .single();

        if (error) {
            console.log(error);
            return;
        }

        setMessages(prev => {
            if (prev.some(m => m.id === data.id)) {
                return prev;
            }

            return [...prev, data];
        });

        setMessage("");
    }

    // Wylogowywanie
    async function handleLogout() {
        await supabase.auth.signOut({ scope: "local" });
        navigate("/login");
    }

    return (
        <div className="main-page">

            <h1>Komunikator</h1>

            <div className="LeftBox">

                <p>Witaj, {username}!</p>

                <button onClick={() => setShowAddFriend(!showAddFriend)}>
                    {showAddFriend ? "Anuluj" : "+ Dodaj znajomego"}
                </button>

                {showAddFriend && (
                    <form onSubmit={handleAddFriend}>

                        <input
                            value={friendUsername}
                            onChange={e => setFriendUsername(e.target.value)}
                            placeholder="Nazwa użytkownika"
                        />

                        <button type="submit">
                            Dodaj
                        </button>

                        <p>{friendError}</p>
                        <p>{friendSuccess}</p>

                    </form>
                )}

                <h3>Znajomi</h3>

                {friends.length === 0 && (
                    <p>Nie masz jeszcze znajomych.</p>
                )}

                {friends.map(friend => (
                    <button
                        key={friend.id}
                        onClick={() => setSelectedFriend(friend)}
                    >
                        {friend.username}
                    </button>
                ))}

            </div>

            <div className="msgbox">

                {selectedFriend ? (
                    <>

                        <h2>Rozmowa z {selectedFriend.username}</h2>

                        <div className="MessageBox">

                            {messages.length === 0 && (
                                <p>Nie ma jeszcze wiadomości.</p>
                            )}

                            {messages.map(msg => (
                                <div key={msg.id}>

                                    <strong>
                                        {msg.sender_id === user.id
                                            ? "Ja"
                                            : selectedFriend.username}
                                    </strong>

                                    <p>{msg.content}</p>

                                    <small>
                                        {new Date(msg.created_at).toLocaleString("pl-PL")}
                                    </small>

                                </div>
                            ))}

                        </div>

                        <form onSubmit={handleSend}>

                            <input
                                value={message}
                                onChange={e => setMessage(e.target.value)}
                                placeholder="Napisz wiadomość..."
                            />

                            <button type="submit">
                                Wyślij
                            </button>

                        </form>

                    </>
                ) : (
                    <div className="EmptyChat">
                        <p>Wybierz znajomego, aby rozpocząć rozmowę.</p>
                    </div>
                )}

            </div>

            <button onClick={handleLogout}>
                Wyloguj się
            </button>

        </div>
    );
}

export default MainIndex;
