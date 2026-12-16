import { useState, useEffect } from 'react'
import { io, type Socket } from 'socket.io-client'
import { JoinRoom } from './JoinRoom'
import { ChatRoom } from './ChatRoom'
import './styles/main.scss'

const SOCKET_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

export default function App() {
    const [socket, setSocket] = useState<Socket | null>(null)
    const [pseudo, setPseudo] = useState('')
    const [room, setRoom] = useState('')
    const [joinError, setJoinError] = useState<string | null>(null)

    useEffect(() => () => { socket?.disconnect() }, [socket])

    function handleJoin(p: string, r: string) {
        setJoinError(null)
        const s = io(SOCKET_URL, { transports: ['websocket', 'polling'] })

        const onJoined = () => {
            s.off('error', onError)
            setPseudo(p)
            setRoom(r)
            setSocket(s)
        }
        const onError = (d: { message: string }) => {
            s.off('joined', onJoined)
            s.off('error', onError)
            s.disconnect()
            setJoinError(d.message)
        }

        s.once('joined', onJoined)
        s.once('error', onError)
        s.on('connect', () => {
            s.emit('join-room', { pseudo: p, room: r })
        })
    }

    function handleLeave() {
        socket?.disconnect()
        setSocket(null)
    }

    if (socket) {
        return <ChatRoom socket={socket} pseudo={pseudo} room={room} onLeave={handleLeave} />
    }

    return <JoinRoom onJoin={handleJoin} error={joinError} />
}
