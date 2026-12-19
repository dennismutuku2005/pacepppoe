"use client"

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { Plus, Search, UserPlus, Edit2, Trash2, Smartphone, Network, LifeBuoy, Wallet, RefreshCw, RotateCcw, X, MapPin, Users, CheckCircle2, AlertCircle, ShieldCheck, User, Server, KeyRound, Lock, Coins, Loader2 } from 'lucide-react'
import { Badge } from '@/components/Badge'
import { Skeleton, CardSkeleton, TablePageSkeleton } from '@/components/Skeleton'
import { customerService } from '@/services/isp/customers'
import { routerService } from '@/services/isp/routers'
import { planService } from '@/services/isp/plans'
import { toast } from 'sonner'
import { Modal } from '@/components/Modal'
import { ConfirmModal } from '@/components/ConfirmModal'
import { ClaimPaymentModal } from '@/components/ClaimPaymentModal'
import { HeaderActions, ReloadButton, CustomLoader } from '@/components/Loader'
import { cn } from '@/lib/utils'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'

const MapPicker = dynamic(() => import('@/components/MapPicker'), { 
    ssr: false,
    loading: () => <div className="h-[220px] w-full bg-pace-bg-subtle animate-pulse rounded-xl border border-pace-border flex items-center justify-center text-[10px] font-bold uppercase text-admin-dim tracking-widest">Loading Location Picker...</div>
})

function CustomersContent() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const observerRef = useRef(null)

    const [isLoading, setIsLoading] = useState(true)
    const [isLoadingMore, setIsLoadingMore] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    
    // Subscribers & Infinite Scroll State
    const [customers, setCustomers] = useState([])
    const [page, setPage] = useState(1)
    const [hasMore, setHasMore] = useState(false)
    const [totalCount, setTotalCount] = useState(0)
    const [metrics, setMetrics] = useState({ total: 0, active: 0, suspended: 0, billing: 0 })

    // Auxiliary metadata
    const [routersList, setRoutersList] = useState([])
    const [allPlansList, setAllPlansList] = useState([])
    
    // Filters
    const [search, setSearch] = useState('')
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [filterRouter, setFilterRouter] = useState('')
    const [filterPlan, setFilterPlan] = useState('')
    const [filterStatus, setFilterStatus] = useState('ALL')
    
    // Claim Payment Modal
    const [isClaimModalOpen, setIsClaimModalOpen] = useState(false)

    // Subscriber Add/Edit Modal State
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [currentCustomer, setCurrentCustomer] = useState(null)
    const [deleteTarget, setDeleteTarget] = useState(null)
    const [isDeleting, setIsDeleting] = useState(false)
    const [reinitRowId, setReinitRowId] = useState(null)
    const [isReinitModalOpen, setIsReinitModalOpen] = useState(false)
    const [reinitRouterId, setReinitRouterId] = useState('all')
    const [syncPlansFirst, setSyncPlansFirst] = useState(true)
    const [reinitWorker, setReinitWorker] = useState({
        running: false,
        done: false,
        stage: '',
        total: 0,
        processed: 0,
        succeeded: 0,
        failed: 0,
        results: []
    })
    const cancelReinitRef = useRef(false)
    const [accountLength, setAccountLength] = useState(6) // 4, 5, or 6
    const [isGeneratingAccount, setIsGeneratingAccount] = useState(false)
    const [accountCheckStatus, setAccountCheckStatus] = useState('idle') // 'idle' | 'checking' | 'available' | 'taken'
    const [accountCheckDetails, setAccountCheckDetails] = useState(null)
    const [formData, setFormData] = useState({ 
        firstName: '', 
        lastName: '', 
        phone: '', 
        router_id: '',
        router: '',
        plan_id: '',
        plan: '', 
        price: '', 
        username: '', 
        password: '', 
        status: 'enabled',
        accountNumber: '', 
        activationFee: '', 
        nextPayment: '',
        lat: '', 
        lng: ''
    })

    const fetchGeneratedAccountNumber = async (len = accountLength) => {
        setIsGeneratingAccount(true)
        try {
            const res = await customerService.generateAccountNumber(len)
            if (res?.status === 'success' && res.data?.account_number) {
                setFormData(prev => ({ ...prev, accountNumber: res.data.account_number }))
                setAccountCheckStatus('available')
                setAccountCheckDetails(null)
            }
        } catch (e) {
            console.error("Failed to generate account number", e)
        } finally {
            setIsGeneratingAccount(false)
        }
    }

    // Debounced check to confirm if account number is already in use by any user
    useEffect(() => {
        if (!isModalOpen) {
            setAccountCheckStatus('idle')
            setAccountCheckDetails(null)
            return
        }

        const acc = formData.accountNumber?.trim()
        if (!acc) {
            setAccountCheckStatus('idle')
            setAccountCheckDetails(null)
            return
        }

        setAccountCheckStatus('checking')
        const timer = setTimeout(async () => {
            try {
                const res = await customerService.checkAccountNumber(acc, currentCustomer?.id)
                if (res && res.status === 'success') {
                    if (res.data?.is_available) {
                        setAccountCheckStatus('available')
                        setAccountCheckDetails(null)
                    } else {
                        setAccountCheckStatus('taken')
                        setAccountCheckDetails(res.data?.subscriber || null)
                    }
                } else {
                    setAccountCheckStatus('idle')
                }
            } catch (err) {
                console.error("Account availability check failed:", err)
                setAccountCheckStatus('idle')
            }
        }, 350)

        return () => clearTimeout(timer)
    }, [formData.accountNumber, isModalOpen, currentCustomer?.id])

    // Debounce search input
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search)
        }, 350)
        return () => clearTimeout(timer)
    }, [search])

    // Load auxiliary metadata (Routers & Plans)
    useEffect(() => {
        const fetchAuxMetadata = async () => {
            try {
                const [routerRes, planRes] = await Promise.all([
                    routerService.getRouters(),
                    planService.getPlans()
                ])
                if (routerRes.status === 'success') {
                    setRoutersList(routerRes.data || [])
                }
                if (planRes.status === 'success') {
                    setAllPlansList(planRes.data || [])
                }
            } catch (err) {
                console.error("Failed to load auxiliary metadata:", err)
            }
        }
        fetchAuxMetadata()
    }, [])

    // Server-driven subscriber loader (13 items per fetch)
    const loadSubscribers = async (targetPage = 1, append = false) => {
        if (append) {
            setIsLoadingMore(true)
        } else {
            setIsLoading(true)
        }

        try {
            const subRes = await customerService.getCustomers({
                page: targetPage,
                limit: 13,
                search: debouncedSearch,
                status: filterStatus,
                router_id: filterRouter,
                plan_id: filterPlan
            })

            if (subRes.status === 'success') {
                const enriched = (subRes.data || []).map(c => {
                    const names = c.name ? c.name.split(' ') : ['Subscriber', '']
                    const firstName = names[0] || 'Subscriber'
                    const lastName = names.slice(1).join(' ') || ''
                    return {
                        ...c,
                        firstName,
                        lastName
                    }
                })

                if (append) {
                    setCustomers(prev => [...prev, ...enriched])
                } else {
                    setCustomers(enriched)
                }

                setHasMore(subRes.has_more ?? false)
                setTotalCount(subRes.total ?? 0)

                if (subRes.stats) {
                    setMetrics({
                        total: Number(subRes.stats.total || 0),
                        active: Number(subRes.stats.active || 0),
                        suspended: Number(subRes.stats.suspended || 0),
                        billing: parseFloat(subRes.stats.total_billing || 0)
                    })
                }
            } else {
                if (!append) setCustomers([])
                setHasMore(false)
            }
        } catch (err) {
            console.error("Failed to load subscribers:", err)
            toast.error("Data Load Error", { description: "Failed to load live subscribers from server." })
        } finally {
            setIsLoading(false)
            setIsLoadingMore(false)
        }
    }

    // Trigger fresh load on filters or search change
    useEffect(() => {
        setPage(1)
        loadSubscribers(1, false)
    }, [debouncedSearch, filterRouter, filterPlan, filterStatus])

    // Infinite scroll observer
    useEffect(() => {
        if (isLoading || isLoadingMore || !hasMore) return

        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) {
                const nextPage = page + 1
                setPage(nextPage)
                loadSubscribers(nextPage, true)
            }
        }, { threshold: 0.1, rootMargin: '150px' })

        if (observerRef.current) {
            observer.observe(observerRef.current)
        }

        return () => observer.disconnect()
    }, [hasMore, isLoadingMore, isLoading, page, debouncedSearch, filterRouter, filterPlan, filterStatus])

    const refreshData = async () => {
        setPage(1)
        await Promise.all([
            loadSubscribers(1, false),
            (async () => {
                try {
                    const [routerRes, planRes] = await Promise.all([
                        routerService.getRouters(),
                        planService.getPlans()
                    ])
                    if (routerRes.status === 'success') setRoutersList(routerRes.data || [])
                    if (planRes.status === 'success') setAllPlansList(planRes.data || [])
                } catch (e) {}
            })()
        ])
    }

    const handleNameChange = (field, value) => {
        const nextData = { ...formData, [field]: value }
        const fName = (field === 'firstName' ? value : formData.firstName).toLowerCase().replace(/[^a-z0-9]/g, '')
        const lName = (field === 'lastName' ? value : formData.lastName).toLowerCase().replace(/[^a-z0-9]/g, '')
        if (!currentCustomer && (fName || lName)) {
            nextData.username = `${fName}_${lName}`.replace(/^_|_$/, '')
        }
        setFormData(nextData)
    }

    const handleRouterChange = (routerId) => {
        const selected = routersList.find(r => String(r.id) === String(routerId))
        setFormData(prev => ({
            ...prev,
            router_id: routerId,
            router: selected ? selected.name : '',
            // Reset plan when router changes so user picks from this router's packages
            plan_id: '',
            plan: '',
            price: ''
        }))
    }

    const handlePlanChange = (planId) => {
        const selected = allPlansList.find(p => String(p.id) === String(planId))
        setFormData(prev => ({
            ...prev,
            plan_id: planId,
            plan: selected ? selected.name : '',
            price: selected && selected.price !== undefined ? String(selected.price) : ''
        }))
    }

    const handleOpenModal = (c = null) => {
        const defaultNextPay = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
        if (c) {
            setCurrentCustomer(c)
            setFormData({ 
                firstName: c.firstName || c.name?.split(' ')[0] || '',
                lastName: c.lastName || c.name?.split(' ').slice(1).join(' ') || '',
                phone: c.phone || '',
                router_id: c.router_id ? String(c.router_id) : '',
                router: c.router || '',
                plan_id: c.plan_id ? String(c.plan_id) : '',
                plan: c.plan || '',
                price: c.price !== undefined ? String(c.price) : '',
                username: c.username || '',
                password: c.password || '',
                status: c.status || 'enabled',
                accountNumber: c.accountNumber || '',
                activationFee: '',
                nextPayment: c.nextPayment ? c.nextPayment.split(' ')[0] : defaultNextPay,
                lat: c.lat ? String(c.lat) : '',
                lng: c.lng ? String(c.lng) : ''
            })
        } else {
            setCurrentCustomer(null)
            setAccountLength(6)
            setFormData({ 
                firstName: '', 
                lastName: '', 
                phone: '', 
                router_id: routersList.length > 0 ? String(routersList[0].id) : '',
                router: routersList.length > 0 ? routersList[0].name : '',
                plan_id: '',
                plan: '', 
                price: '', 
                username: '', 
                password: '', 
                status: 'enabled',
                accountNumber: '', 
                activationFee: '', 
                nextPayment: defaultNextPay,
                lat: '', 
                lng: ''
            })
            fetchGeneratedAccountNumber(6)
        }
        setIsModalOpen(true)
    }

    const handleSave = async (e) => {
        e.preventDefault()
        if (!formData.firstName || !formData.lastName || !formData.phone || !formData.username || !formData.password || !formData.router_id || !formData.plan_id) {
            toast.error('Missing Required Fields', {
                description: 'Please ensure First Name, Last Name, Phone, Router, QoS Plan, PPPoE Username, and Password are provided.'
            })
            return
        }

        if (accountCheckStatus === 'taken') {
            toast.error('Account Number In Use', {
                description: `Account number "${formData.accountNumber}" is already registered to another subscriber. Please change it or click Auto-Generate.`
            })
            return
        }

        setIsSaving(true)
        const fullName = `${formData.firstName.trim()} ${formData.lastName.trim()}`
        const payload = {
            name: fullName,
            username: formData.username.trim(),
            password: formData.password.trim(),
            phone: formData.phone.trim(),
            account_number: formData.accountNumber.trim(),
            account_length: accountLength,
            router_id: Number(formData.router_id),
            plan_id: Number(formData.plan_id),
            activation_fee: formData.activationFee ? parseFloat(formData.activationFee) : 0,
            next_payment: formData.nextPayment || null,
            status: formData.status || 'enabled'
        }

        try {
            if (currentCustomer) {
                const res = await customerService.updateCustomer(currentCustomer.id, payload)
                if (res?.status === 'success') {
                    toast.success('Subscriber Updated', {
                        description: `Profile for ${formData.username} has been saved.`
                    })
                    setIsModalOpen(false)
                    await refreshData()
                } else {
                    toast.error('Update Failed', { description: res?.message || 'Could not update subscriber.' })
                }
            } else {
                const res = await customerService.createCustomer(payload)
                if (res?.status === 'success') {
                    toast.success('Subscriber Created', {
                        description: `New PPPoE subscriber ${formData.username} provisioned on ${formData.router}.`
                    })
                    setIsModalOpen(false)
                    await refreshData()
                } else {
                    toast.error('Creation Failed', { description: res?.message || 'Could not create subscriber.' })
                }
            }
        } catch (err) {
            console.error("Save customer error:", err)
            toast.error('Network Error', { description: 'Failed to communicate with server.' })
        } finally {
            setIsSaving(false)
        }
    }

    const promptDelete = (c) => {
        setDeleteTarget(c)
    }

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return
        setIsDeleting(true)
        try {
            const res = await customerService.deleteCustomer(deleteTarget.id)
            if (res?.status === 'success') {
                toast.success('Subscriber Deleted', {
                    description: `Subscriber ${deleteTarget.name || deleteTarget.username} has been removed.`
                })
                setDeleteTarget(null)
                await refreshData()
            } else {
                toast.error('Delete Failed', { description: res?.message || 'Could not delete subscriber.' })
            }
        } catch (err) {
            console.error("Delete customer error:", err)
            toast.error('Delete Failed', { description: err?.message || 'Failed to contact backend.' })
        } finally {
            setIsDeleting(false)
        }
    }

    const handleToggleStatus = async (id, currentStatus) => {
        const newStatus = currentStatus === 'enabled' ? 'disabled' : 'enabled'
        try {
            const res = await customerService.toggleStatus(id, newStatus)
            if (res?.status === 'success') {
                toast.info(newStatus === 'enabled' ? 'Access Enabled' : 'Access Suspended', {
                    description: `Subscriber state updated to ${newStatus}.`
                })
                await refreshData()
            } else {
                toast.error('Status Toggle Failed', { description: res?.message || 'Could not update status.' })
            }
        } catch (err) {
            console.error("Toggle status error:", err)
            toast.error('Status Toggle Failed', { description: 'Network error.' })
        }
    }

    const handleReinitializeRow = async (c) => {
        if (!c?.id || reinitRowId) return
        setReinitRowId(c.id)
        try {
            const res = await customerService.reinitializeCustomer(c.id, true)
            if (res?.status === 'success') {
                toast.success('Subscriber Reinitialized', {
                    description: `"${c.username}" restored to MikroTik with comment & ${c.status === 'enabled' ? 'enabled' : 'disabled'} status.`
                })
            } else {
                toast.error('Reinitialize Failed', { description: res?.message || 'Could not sync subscriber to MikroTik.' })
            }
        } catch (err) {
            toast.error('Reinitialize Error', { description: err?.message || 'Failed to communicate with server.' })
        } finally {
            setReinitRowId(null)
        }
    }

    const openBulkReinitModal = () => {
        cancelReinitRef.current = false
        setReinitRouterId(filterRouter ? String(filterRouter) : 'all')
        setSyncPlansFirst(true)
        setReinitWorker({
            running: false,
            done: false,
            stage: '',
            total: 0,
            processed: 0,
            succeeded: 0,
            failed: 0,
            results: []
        })
        setIsReinitModalOpen(true)
    }

    const handleStartBulkReinit = async () => {
        cancelReinitRef.current = false
        const rParam = reinitRouterId === 'all' ? '' : reinitRouterId

        setReinitWorker({
            running: true,
            done: false,
            stage: syncPlansFirst ? 'Syncing PPPoE package profiles first…' : 'Fetching subscriber list…',
            total: 0,
            processed: 0,
            succeeded: 0,
            failed: 0,
            results: []
        })

        try {
            if (syncPlansFirst) {
                try {
                    await planService.reinitializePlans({ router_id: rParam })
                } catch (planErr) {
                    // Continue to subscriber sync while surfacing warning
                    toast.warning('Package Sync Warning', { description: planErr?.message || 'Some package profiles could not sync before users.' })
                }
            }

            if (cancelReinitRef.current) {
                setReinitWorker(prev => ({ ...prev, running: false, done: true, stage: 'Stopped' }))
                return
            }

            setReinitWorker(prev => ({ ...prev, stage: 'Loading subscribers for MikroTik reinitialize…' }))
            const listRes = await customerService.getReinitializeTargets(rParam)
            const targets = listRes?.data?.targets || []

            if (targets.length === 0) {
                toast.info('No Subscribers Found', { description: 'No matching PPPoE subscribers for the selected router.' })
                setReinitWorker(prev => ({ ...prev, running: false, done: true, stage: 'No subscribers found' }))
                return
            }

            setReinitWorker({
                running: true,
                done: false,
                stage: 'Restoring PPPoE secrets & comments on MikroTik…',
                total: targets.length,
                processed: 0,
                succeeded: 0,
                failed: 0,
                results: []
            })

            const chunkSize = 5
            let processed = 0
            let succeeded = 0
            let failed = 0
            const allResults = []

            for (let i = 0; i < targets.length; i += chunkSize) {
                if (cancelReinitRef.current) break
                const chunk = targets.slice(i, i + chunkSize)
                const ids = chunk.map(item => item.id)

                try {
                    const res = await customerService.reinitializeCustomers({
                        router_id: rParam,
                        ids,
                        sync_plans: !syncPlansFirst
                    })
                    const batchResults = res?.data?.results || []
                    if (batchResults.length > 0) {
                        batchResults.forEach((r) => {
                            if (r.ok) succeeded++
                            else failed++
                            allResults.push(r)
                        })
                    } else {
                        chunk.forEach((item) => {
                            failed++
                            allResults.push({
                                id: item.id,
                                username: item.username,
                                name: item.name,
                                router_name: item.router_name,
                                ok: false,
                                error: res?.message || 'Unknown error'
                            })
                        })
                    }
                } catch (err) {
                    chunk.forEach((item) => {
                        failed++
                        allResults.push({
                            id: item.id,
                            username: item.username,
                            name: item.name,
                            router_name: item.router_name,
                            ok: false,
                            error: err?.message || 'Network/API error'
                        })
                    })
                }

                processed += chunk.length
                setReinitWorker({
                    running: !cancelReinitRef.current && processed < targets.length,
                    done: processed >= targets.length || cancelReinitRef.current,
                    stage: processed >= targets.length ? 'Completed' : `Restoring users (${processed}/${targets.length})…`,
                    total: targets.length,
                    processed,
                    succeeded,
                    failed,
                    results: [...allResults]
                })
            }

            if (cancelReinitRef.current) {
                toast.info('Worker Stopped', { description: `Reinitialized ${succeeded} of ${processed} processed subscribers.` })
            } else if (failed === 0) {
                toast.success('All Users Reinitialized', { description: `${succeeded} subscriber(s) restored to MikroTik with exact comments.` })
            } else {
                toast.warning('Worker Finished With Errors', { description: `${succeeded} succeeded, ${failed} failed.` })
            }
        } catch (err) {
            toast.error('Worker Failed', { description: err?.message || 'Failed to run subscriber reinitialize worker.' })
            setReinitWorker(prev => ({ ...prev, running: false, done: true, stage: 'Failed' }))
        }
    }

    // Deep link status filter support (?status=active / ?status=suspended)
    useEffect(() => {
        if (typeof window !== 'undefined') {
            const st = searchParams.get('status')
            if (st) {
                const clean = st.toLowerCase()
                if (clean === 'active' || clean === 'enabled') setFilterStatus('enabled')
                else if (clean === 'suspended' || clean === 'disabled') setFilterStatus('disabled')
            }
        }
    }, [searchParams])

    // Filter plans attached to the currently selected router in the modal
    const availablePlansForSelectedRouter = allPlansList.filter(
        p => String(p.router_id) === String(formData.router_id)
    )

    return (
        <div className="space-y-6 animate-in fade-in duration-500 max-w-[1600px] mx-auto pb-12 font-figtree">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pace-border pb-6">
                <div>
                    <h1 className="text-xl font-medium text-admin-value tracking-tight">Subscriber Management</h1>
                    <p className="text-xs font-medium text-gray-400 mt-1">PPPoE subscriber provisioning, authentication secrets, and QoS profiles.</p>
                </div>
                <HeaderActions>
                    <button
                        onClick={() => setIsClaimModalOpen(true)}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 rounded-xl hover:bg-emerald-500/20 transition-all text-xs font-semibold cursor-pointer shadow-xs active:scale-[0.98]"
                        title="Claim unallocated payment made with wrong account number"
                    >
                        <Coins size={14} />
                        <span>Claim M-Pesa Payment</span>
                    </button>
                    <ReloadButton
                        onClick={refreshData}
                        isLoading={isLoading}
                        label="Refresh List"
                        title="Refresh subscribers"
                    />
                    <button
                        type="button"
                        onClick={openBulkReinitModal}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-pace-purple/5 text-pace-purple border border-pace-purple/20 rounded-xl hover:bg-pace-purple/10 transition-all text-xs font-semibold cursor-pointer"
                        title="Run worker to restore all PPPoE users and comments to MikroTik"
                    >
                        <RotateCcw size={14} />
                        <span>Reinitialize Users</span>
                    </button>
                    <button 
                        onClick={() => handleOpenModal()}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 bg-pace-purple text-white rounded-xl text-xs font-semibold hover:bg-pace-purple/90 shadow-sm transition-all active:scale-[0.98] cursor-pointer"
                    >
                        <UserPlus size={15} />
                        <span>Add Subscriber</span>
                    </button>
                </HeaderActions>
            </div>

            {/* Top Metrics Cards - Dashboard Theme */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {isLoading && customers.length === 0 ? (
                    [...Array(4)].map((_, i) => <CardSkeleton key={i} />)
                ) : [
                    {
                        label: "Total Subscribers",
                        value: metrics.total.toLocaleString(),
                        sub: "All registered accounts",
                        icon: Users,
                        color: 'text-pace-purple',
                        bg: 'bg-pace-purple/5',
                        iconBorder: 'border-pace-purple/10 group-hover:border-pace-purple/30',
                        accent: 'bg-gradient-to-b from-pace-purple to-indigo-500',
                        filter: 'ALL'
                    },
                    {
                        label: "Active Accounts",
                        value: metrics.active.toLocaleString(),
                        sub: "Connected & provisioned",
                        icon: CheckCircle2,
                        color: 'text-emerald-500',
                        bg: 'bg-emerald-500/5',
                        iconBorder: 'border-emerald-500/10 group-hover:border-emerald-500/30',
                        accent: 'bg-gradient-to-b from-emerald-400 to-teal-500',
                        filter: 'enabled'
                    },
                    {
                        label: "Suspended Accounts",
                        value: metrics.suspended.toLocaleString(),
                        sub: "Disabled or disconnected",
                        icon: AlertCircle,
                        color: 'text-rose-500',
                        bg: 'bg-rose-500/5',
                        iconBorder: 'border-rose-500/10 group-hover:border-rose-500/30',
                        accent: 'bg-gradient-to-b from-rose-400 to-red-500',
                        filter: 'disabled'
                    },
                    {
                        label: "Monthly Billing Value",
                        value: `KES ${metrics.billing.toLocaleString()}`,
                        sub: "Combined package value",
                        icon: Wallet,
                        color: 'text-blue-500',
                        bg: 'bg-blue-500/5',
                        iconBorder: 'border-blue-500/10 group-hover:border-blue-500/30',
                        accent: 'bg-gradient-to-b from-blue-400 to-cyan-500',
                        filter: 'ALL'
                    },
                ].map((metric, i) => {
                    const isActive = filterStatus.toLowerCase() === metric.filter.toLowerCase()
                    return (
                        <div
                            key={i}
                            onClick={() => {
                                if (metric.filter === 'ALL') {
                                    setFilterStatus('ALL')
                                } else {
                                    setFilterStatus(prev => prev === metric.filter ? 'ALL' : metric.filter)
                                }
                            }}
                            className={cn(
                                "relative overflow-hidden group bg-gradient-to-br from-card-bg to-card-bg-subtle/70 border rounded-2xl p-3.5 sm:p-5 shadow-sm transition-all duration-300 min-w-0 cursor-pointer",
                                isActive && metric.filter !== 'ALL'
                                    ? "border-pace-purple ring-1 ring-pace-purple/30 shadow-md"
                                    : "border-pace-border hover:border-pace-purple/30 hover:shadow-md"
                            )}
                        >
                            {/* Left accent color strip */}
                            <div className={cn("absolute left-0 top-0 bottom-0 w-1", metric.accent)} />
                            
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[11px] sm:text-xs font-medium text-admin-dim group-hover:text-admin-value transition-colors duration-300 truncate" title={metric.label}>
                                        {metric.label}
                                    </p>
                                    <p className="text-sm sm:text-base font-medium text-admin-value mt-1 group-hover:scale-[1.02] transition-transform origin-left duration-300 truncate tabular-nums">
                                        {metric.value}
                                    </p>
                                    <div className="flex items-center gap-2 mt-0.5">
                                        <p className="text-[10px] text-admin-dim truncate">{metric.sub}</p>
                                    </div>
                                </div>
                                <div className={cn("w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center border transition-all duration-300 shrink-0 group-hover:scale-105", metric.iconBorder, metric.bg)}>
                                    <metric.icon className={cn(metric.color, "w-3.5 h-3.5 sm:w-4 sm:h-4")} />
                                </div>
                            </div>
                        </div>
                    )
                })}
            </div>

            {/* Controls */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                {/* Search */}
                <div className="relative flex-1 max-w-md group">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-admin-dim group-focus-within:text-pace-purple transition-colors" size={14} />
                    <input
                        type="text"
                        placeholder="Search by name, username, phone, account…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full pl-10 pr-4 py-2 bg-card-bg border border-pace-border rounded-xl text-xs font-medium text-admin-value focus:outline-none focus:border-pace-purple transition-all"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Status filter pills */}
                    {[
                        { label: 'All', value: 'ALL' },
                        { label: 'Active', value: 'enabled' },
                        { label: 'Suspended', value: 'disabled' }
                    ].map((st) => (
                        <button
                            key={st.value}
                            onClick={() => setFilterStatus(st.value)}
                            className={cn(
                                "px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer",
                                filterStatus.toLowerCase() === st.value.toLowerCase()
                                    ? "bg-pace-purple text-white shadow-sm"
                                    : "bg-pace-bg-subtle text-admin-dim hover:bg-pace-purple/10 hover:text-pace-purple border border-pace-border"
                            )}
                        >
                            {st.label}
                        </button>
                    ))}

                    {/* Router Filter */}
                    <select
                        value={filterRouter}
                        onChange={e => setFilterRouter(e.target.value)}
                        className="px-3 py-1.5 bg-card-bg border border-pace-border rounded-xl text-xs font-medium text-admin-value focus:outline-none focus:border-pace-purple transition-all cursor-pointer"
                    >
                        <option value="">All Routers</option>
                        {routersList.map(r => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                    </select>

                    {/* Plan Filter */}
                    <select
                        value={filterPlan}
                        onChange={e => setFilterPlan(e.target.value)}
                        className="px-3 py-1.5 bg-card-bg border border-pace-border rounded-xl text-xs font-medium text-admin-value focus:outline-none focus:border-pace-purple transition-all cursor-pointer"
                    >
                        <option value="">All Plans</option>
                        {allPlansList.map(p => (
                            <option key={p.id} value={p.id}>{p.name} {p.price ? `(KES ${p.price})` : ''}</option>
                        ))}
                    </select>

                    {/* Clear filters */}
                    {(filterRouter || filterPlan || search || filterStatus !== 'ALL') && (
                        <button
                            onClick={() => { setSearch(''); setFilterRouter(''); setFilterPlan(''); setFilterStatus('ALL') }}
                            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-admin-dim border border-pace-border rounded-xl hover:text-red-500 hover:border-red-400/40 transition-all cursor-pointer"
                        >
                            <X size={13} /> Clear
                        </button>
                    )}
                </div>
            </div>

            {/* Subscribers Matrix Table */}
            <div className="bg-card-bg border border-pace-border rounded-2xl overflow-hidden shadow-sm w-full">
                <div className="overflow-x-auto w-full">
                    <table className="w-full text-left whitespace-nowrap min-w-[950px]">
                        <thead>
                            <tr className="bg-pace-bg-subtle/50 border-b border-pace-border font-semibold text-admin-dim uppercase tracking-wider text-[10px]">
                                <th className="px-6 py-3.5">Subscriber / Account</th>
                                <th className="px-6 py-3.5">PPPoE Credentials</th>
                                <th className="px-6 py-3.5">Mikrotik</th>
                                <th className="px-6 py-3.5">Assigned Plan</th>
                                <th className="px-6 py-3.5 text-center">Billing & Expiry</th>
                                <th className="px-6 py-3.5 text-center">Status</th>
                                <th className="px-6 py-3.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-pace-border/70">
                            {isLoading && customers.length === 0 ? (
                                Array.from({ length: 7 }).map((_, i) => (
                                    <tr key={i} className="animate-pulse">
                                        <td className="px-6 py-4"><div className="h-4 w-32 bg-pace-bg-subtle rounded" /></td>
                                        <td className="px-6 py-4"><div className="h-4 w-28 bg-pace-bg-subtle rounded" /></td>
                                        <td className="px-6 py-4"><div className="h-4 w-24 bg-pace-bg-subtle rounded" /></td>
                                        <td className="px-6 py-4"><div className="h-4 w-28 bg-pace-bg-subtle rounded" /></td>
                                        <td className="px-6 py-4 text-center"><div className="h-4 w-20 bg-pace-bg-subtle rounded mx-auto" /></td>
                                        <td className="px-6 py-4 text-center"><div className="h-5 w-16 bg-pace-bg-subtle rounded-full mx-auto" /></td>
                                        <td className="px-6 py-4 text-right"><div className="h-4 w-16 bg-pace-bg-subtle rounded ml-auto" /></td>
                                    </tr>
                                ))
                            ) : customers.length === 0 ? (
                                <tr>
                                    <td colSpan="7" className="py-24 text-center">
                                        <div className="flex flex-col items-center justify-center gap-2">
                                            <div className="w-12 h-12 rounded-2xl bg-pace-bg-subtle flex items-center justify-center text-admin-dim">
                                                <Users size={24} />
                                            </div>
                                            <p className="text-sm font-medium text-admin-value">No subscribers found</p>
                                            <p className="text-xs text-admin-dim font-normal">Add a subscriber or adjust your filters above.</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                customers.map((c) => {
                                    const fullName = c.name || `${c.firstName} ${c.lastName}`
                                    const isEnabled = c.status === 'enabled' || c.status === 'active'

                                    const routerObj = routersList.find(r => String(r.id) === String(c.router_id) || r.name === c.router)
                                    const planObj = allPlansList.find(p => String(p.id) === String(c.plan_id))
                                    const routerFromPlan = planObj?.router_id ? routersList.find(r => String(r.id) === String(planObj.router_id)) : null

                                    const routerName = (c.router && c.router !== 'Unassigned')
                                        ? c.router
                                        : (routerObj?.name || routerFromPlan?.name || 'Unassigned')

                                    return (
                                        <tr key={c.id} className="hover:bg-pace-bg-subtle/40 transition-colors group">
                                            {/* Subscriber */}
                                            <td className="px-6 py-3.5">
                                                <div className="flex flex-col">
                                                    <span className="font-medium text-admin-value text-xs group-hover:text-pace-purple transition-colors">{fullName}</span>
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                        <span className="text-[11px] text-admin-dim font-mono">{c.accountNumber || c.phone}</span>
                                                        {c.phone && c.accountNumber && c.accountNumber !== c.phone && (
                                                             <>
                                                                <span className="text-[10px] text-gray-400">•</span>
                                                                <span className="text-[11px] text-admin-dim font-normal">{c.phone}</span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>

                                            {/* PPPoE Credentials */}
                                            <td className="px-6 py-3.5">
                                                <div className="flex flex-col">
                                                    <span className="text-xs font-mono font-medium text-pace-purple">{c.username}</span>
                                                    <span className="text-[10px] text-admin-dim font-normal">PAP/CHAP</span>
                                                </div>
                                            </td>

                                            {/* Router Gateway */}
                                            <td className="px-6 py-3.5 text-xs font-normal text-admin-value">
                                                <span>{routerName}</span>
                                            </td>

                                            {/* Plan */}
                                            <td className="px-6 py-3.5">
                                                <div className="flex flex-col">
                                                    <span className="font-medium text-admin-value text-xs">{c.plan || 'Standard Plan'}</span>
                                                    <span className="text-[11px] text-admin-dim font-normal mt-0.5">
                                                        KES {Number(c.price || 0).toLocaleString()}
                                                    </span>
                                                </div>
                                            </td>

                                            {/* Billing / Expiry */}
                                            <td className="px-6 py-3.5 text-center">
                                                <div className="flex flex-col items-center">
                                                    <span className="text-xs font-mono font-normal text-admin-value">
                                                        {c.nextPayment ? c.nextPayment.split(' ')[0] : 'No Expiry'}
                                                    </span>
                                                </div>
                                            </td>

                                            {/* Status Toggle */}
                                            <td className="px-6 py-3.5 text-center">
                                                <button 
                                                    onClick={() => handleToggleStatus(c.id, c.status)}
                                                    className="transition-transform active:scale-95 cursor-pointer"
                                                    title={isEnabled ? "Click to suspend account" : "Click to activate account"}
                                                >
                                                    <Badge variant={isEnabled ? 'success' : 'error'} className="text-[10px] font-medium">
                                                        {isEnabled ? 'Active' : 'Suspended'}
                                                    </Badge>
                                                </button>
                                            </td>

                                            {/* Actions */}
                                            <td className="px-6 py-3.5 text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReinitializeRow(c)}
                                                        disabled={reinitRowId === c.id}
                                                        className="p-1.5 text-admin-dim hover:text-emerald-600 hover:bg-emerald-500/10 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                                        title="Reinitialize secret & comment to MikroTik"
                                                    >
                                                        <RotateCcw size={14} className={cn(reinitRowId === c.id && "animate-spin text-emerald-600")} />
                                                    </button>
                                                    <button 
                                                        onClick={() => router.push(`/dashboard/tickets?customer=${encodeURIComponent(fullName)}`)}
                                                        className="p-1.5 text-admin-dim hover:text-pace-purple hover:bg-pace-purple/10 rounded-lg transition-colors cursor-pointer"
                                                        title="Open Support Ticket"
                                                    >
                                                        <LifeBuoy size={14} />
                                                    </button>
                                                    <button 
                                                        onClick={() => handleOpenModal(c)}
                                                        className="p-1.5 text-admin-dim hover:text-pace-purple hover:bg-pace-purple/10 rounded-lg transition-colors cursor-pointer"
                                                        title="Edit Subscriber Profile"
                                                    >
                                                        <Edit2 size={14} />
                                                    </button>
                                                    <button 
                                                        onClick={() => promptDelete(c)}
                                                        className="p-1.5 text-admin-dim hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                                                        title="Delete Subscriber"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })
                            )}

                            {/* Infinite Scroll Bottom Sentinel / Loader */}
                            {hasMore && (
                                <tr ref={observerRef}>
                                    <td colSpan="7" className="px-6 py-4 text-center">
                                        <div className="flex items-center justify-center gap-2 text-admin-dim text-xs font-medium py-2">
                                            <Loader2 className="animate-spin text-pace-purple" size={16} />
                                            <span>Loading more subscribers...</span>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Infinite Scroll Status & Progress Footer */}
                <div className="px-6 py-4 border-t border-pace-border flex flex-col sm:flex-row items-center justify-between gap-3 bg-pace-bg-subtle/20 text-xs text-admin-dim">
                    <div className="flex items-center gap-2">
                        <span>
                            Showing <span className="font-semibold text-admin-value font-mono">{customers.length}</span> of <span className="font-semibold text-admin-value font-mono">{totalCount}</span> subscribers
                        </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                        {hasMore ? (
                            <span className="flex items-center gap-1.5 text-admin-dim">
                                <span className="w-2 h-2 rounded-full bg-pace-purple animate-ping" />
                                Scroll down to load more
                            </span>
                        ) : customers.length > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                                <CheckCircle2 size={13} /> All {totalCount} subscribers loaded
                            </span>
                        ) : null}
                    </div>
                </div>
            </div>

            {/* Subscriber Add/Edit Modal */}
            <Modal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                title={currentCustomer ? 'Edit Subscriber Profile' : 'Add PPPoE Subscriber'}
                description={currentCustomer ? `Update PPPoE credentials and QoS tier for ${currentCustomer.username}` : 'Provision a new PPPoE subscriber directly to your MikroTik router and billing system.'}
                maxWidth="max-w-2xl"
            >
                <form onSubmit={handleSave} className="space-y-4 font-figtree">
                    
                    {/* SECTION 1: Identity & Billing Account */}
                    <div className="bg-card-bg/60 border border-pace-border/80 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                        <div className="flex items-center gap-2 pb-1 border-b border-pace-border/50">
                            <div className="w-6 h-6 rounded-lg bg-pace-purple/10 text-pace-purple flex items-center justify-center">
                                <User size={13} />
                            </div>
                            <h4 className="text-xs font-bold text-admin-value uppercase tracking-wider">
                                1. Personal & Billing Identity
                            </h4>
                        </div>

                        {/* First Name & Last Name */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">First Name <span className="text-red-500">*</span></label>
                                <input 
                                    type="text" required
                                    value={formData.firstName}
                                    onChange={(e) => handleNameChange('firstName', e.target.value)}
                                    placeholder="e.g. Dennis"
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">Last / Surname <span className="text-red-500">*</span></label>
                                <input 
                                    type="text" required
                                    value={formData.lastName}
                                    onChange={(e) => handleNameChange('lastName', e.target.value)}
                                    placeholder="e.g. Mutuku"
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                        </div>

                        {/* Mobile Contact */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-admin-dim">Mobile Contact <span className="text-red-500">*</span></label>
                            <div className="relative">
                                <Smartphone className="absolute left-3 top-1/2 -translate-y-1/2 text-admin-dim" size={14} />
                                <input 
                                    type="text" required
                                    value={formData.phone}
                                    onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                                    placeholder="07XXXXXXXX"
                                    className="w-full pl-9 pr-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                        </div>

                        {/* Paybill Account Reference */}
                        <div className="space-y-1.5 pt-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="text-[11px] font-semibold text-admin-dim flex items-center gap-1.5">
                                    <span>Paybill Account Reference</span>
                                    <span className="text-red-500">*</span>
                                </label>

                                <div className="flex items-center gap-2">
                                    <div className="flex items-center bg-pace-bg-subtle/80 border border-pace-border rounded-lg p-0.5 shadow-2xs">
                                        <span className="text-[10px] text-admin-dim font-bold px-1.5 uppercase">Length:</span>
                                        {[4, 5, 6].map(len => (
                                            <button
                                                key={len}
                                                type="button"
                                                onClick={() => {
                                                    setAccountLength(len);
                                                    fetchGeneratedAccountNumber(len);
                                                }}
                                                className={cn(
                                                    "px-2 py-0.5 text-[10px] font-bold rounded-md transition-all cursor-pointer",
                                                    accountLength === len
                                                        ? "bg-pace-purple text-white shadow-xs"
                                                        : "text-admin-dim hover:text-admin-value"
                                                )}
                                                title={`Generate ${len}-character account number`}
                                            >
                                                {len} Digits
                                            </button>
                                        ))}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => fetchGeneratedAccountNumber(accountLength)}
                                        disabled={isGeneratingAccount}
                                        className="px-2.5 py-1 bg-pace-bg-subtle/80 hover:bg-pace-purple/10 border border-pace-border hover:border-pace-purple/30 text-admin-dim hover:text-pace-purple rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer active:scale-95 disabled:opacity-50"
                                        title="Auto-generate new unique account code"
                                    >
                                        <RefreshCw size={11} className={cn(isGeneratingAccount && "animate-spin text-pace-purple")} />
                                        <span>Auto-Generate</span>
                                    </button>
                                </div>
                            </div>

                            <div className="relative">
                                <input 
                                    type="text"
                                    required
                                    value={formData.accountNumber}
                                    onChange={(e) => {
                                        const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
                                        setFormData(prev => ({ ...prev, accountNumber: clean }));
                                    }}
                                    placeholder="e.g. ACC01, PAC99, 102938"
                                    className={cn(
                                        "w-full pl-3.5 pr-36 py-2.5 bg-pace-bg-subtle/70 border rounded-xl text-sm font-mono font-bold tracking-wider outline-none transition-all",
                                        accountCheckStatus === 'taken' 
                                            ? "border-rose-500/80 text-rose-500 focus:ring-1 focus:ring-rose-500/30" 
                                            : accountCheckStatus === 'available'
                                            ? "border-emerald-500/60 text-pace-purple focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30"
                                            : "border-pace-border text-pace-purple focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30"
                                    )}
                                />
                                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center">
                                    {isGeneratingAccount || accountCheckStatus === 'checking' ? (
                                        <span className="text-[10px] font-semibold text-admin-dim bg-pace-bg-subtle border border-pace-border px-2 py-0.5 rounded-md flex items-center gap-1.5">
                                            <RefreshCw size={11} className="animate-spin text-pace-purple" /> Checking...
                                        </span>
                                    ) : accountCheckStatus === 'available' ? (
                                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <CheckCircle2 size={12} className="text-emerald-500" /> Available
                                        </span>
                                    ) : accountCheckStatus === 'taken' ? (
                                        <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <AlertCircle size={12} className="text-rose-500" /> In Use
                                        </span>
                                    ) : (
                                        <span className="text-[10px] font-semibold text-admin-dim bg-pace-bg-subtle border border-pace-border px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <ShieldCheck size={12} /> Custom / Auto
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Validation Feedback message */}
                            {accountCheckStatus === 'taken' ? (
                                <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-rose-600 dark:text-rose-400 text-[11px] font-medium">
                                    <AlertCircle size={13} className="shrink-0 text-rose-500" />
                                    <span>
                                        Account <strong>{formData.accountNumber}</strong> is already assigned to {accountCheckDetails ? <strong>{accountCheckDetails.name} ({accountCheckDetails.username})</strong> : 'another subscriber'}. Please enter a unique account code.
                                    </span>
                                </div>
                            ) : accountCheckStatus === 'available' ? (
                                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 pl-1 flex items-center gap-1">
                                    <CheckCircle2 size={11} /> Account number is unique and verified available for M-Pesa bill payments.
                                </p>
                            ) : (
                                <p className="text-[10px] text-admin-dim pl-1">
                                    Type a custom alphanumeric account code or click Auto-Generate. System validates uniqueness before saving.
                                </p>
                            )}
                        </div>
                    </div>

                    {/* SECTION 2: Router & QoS Plan */}
                    <div className="bg-card-bg/60 border border-pace-border/80 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                        <div className="flex items-center gap-2 pb-1 border-b border-pace-border/50">
                            <div className="w-6 h-6 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center">
                                <Server size={13} />
                            </div>
                            <h4 className="text-xs font-bold text-admin-value uppercase tracking-wider">
                                2. Router & QoS Package
                            </h4>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Router Selection */}
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">Gateway Router <span className="text-red-500">*</span></label>
                                <select 
                                    required
                                    value={formData.router_id}
                                    onChange={(e) => handleRouterChange(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-semibold text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all cursor-pointer appearance-none"
                                >
                                    <option value="">-- Select MikroTik Router --</option>
                                    {routersList.map(r => (
                                        <option key={r.id} value={r.id}>
                                            {r.name} ({r.ip || 'No IP'}) {r.status ? `• ${r.status}` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Plan Selection */}
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">Service QoS Plan <span className="text-red-500">*</span></label>
                                <select 
                                    required
                                    disabled={!formData.router_id}
                                    value={formData.plan_id}
                                    onChange={(e) => handlePlanChange(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-semibold text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all cursor-pointer appearance-none disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {!formData.router_id ? (
                                        <option value="">Select a router first</option>
                                    ) : availablePlansForSelectedRouter.length === 0 ? (
                                        <option value="">No plans configured for this router</option>
                                    ) : (
                                        <>
                                            <option value="">-- Select QoS Plan --</option>
                                            {availablePlansForSelectedRouter.map(p => (
                                                <option key={p.id} value={p.id}>
                                                    {p.name} ({p.bandwidth}) — KES {Number(p.price).toLocaleString()}
                                                </option>
                                            ))}
                                        </>
                                    )}
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* SECTION 3: PPPoE Credentials & Expiry */}
                    <div className="bg-card-bg/60 border border-pace-border/80 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                        <div className="flex items-center gap-2 pb-1 border-b border-pace-border/50">
                            <div className="w-6 h-6 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                <KeyRound size={13} />
                            </div>
                            <h4 className="text-xs font-bold text-admin-value uppercase tracking-wider">
                                3. PPPoE Secrets & Expiry Settings
                            </h4>
                        </div>

                        {/* PPPoE Credentials */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">PPPoE Username <span className="text-red-500">*</span></label>
                                <input 
                                    type="text" required
                                    value={formData.username}
                                    onChange={(e) => setFormData(prev => ({ ...prev, username: e.target.value }))}
                                    placeholder="pppoe_user"
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-mono font-semibold text-pace-purple outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">PPPoE Password <span className="text-red-500">*</span></label>
                                <input 
                                    type="text" required
                                    value={formData.password}
                                    onChange={(e) => setFormData(prev => ({ ...prev, password: e.target.value }))}
                                    placeholder="secret_password"
                                    className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-mono font-semibold text-pace-purple outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                        </div>

                        {/* Expiry Date, Connection Status & (Optional on Create) Activation Fee */}
                        <div className={`grid grid-cols-1 ${!currentCustomer ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                            {!currentCustomer && (
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold text-admin-dim">Activation Fee (KES)</label>
                                    <input 
                                        type="text"
                                        inputMode="decimal"
                                        value={formData.activationFee}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                                setFormData(prev => ({ ...prev, activationFee: val }));
                                            }
                                        }}
                                        placeholder="0.00"
                                        className="w-full px-3.5 py-2.5 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-mono font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                    />
                                </div>
                            )}
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">Next Expiry Date</label>
                                <input 
                                    type="date"
                                    value={formData.nextPayment}
                                    onChange={(e) => {
                                        const selectedDate = e.target.value;
                                        const now = new Date();
                                        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                                        
                                        setFormData(prev => {
                                            const isFutureOrToday = selectedDate && selectedDate >= todayStr;
                                            return {
                                                ...prev,
                                                nextPayment: selectedDate,
                                                ...(isFutureOrToday ? { status: 'enabled' } : {})
                                            };
                                        });
                                    }}
                                    className="w-full px-3 py-2 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-admin-dim">Account Policy</label>
                                <select 
                                    value={formData.status}
                                    onChange={(e) => setFormData(prev => ({ ...prev, status: e.target.value }))}
                                    className="w-full px-3 py-2 bg-pace-bg-subtle/70 border border-pace-border rounded-xl text-xs font-medium text-admin-value outline-none focus:border-pace-purple focus:ring-1 focus:ring-pace-purple/30 transition-all cursor-pointer appearance-none"
                                >
                                    <option value="enabled">Active / Enabled</option>
                                    <option value="disabled">Suspended / Disabled</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-3 flex items-center justify-end gap-3 border-t border-pace-border">
                        <button 
                            type="button" 
                            onClick={() => setIsModalOpen(false)}
                            className="px-5 py-2.5 border border-pace-border hover:bg-pace-bg-subtle rounded-xl text-xs font-semibold text-admin-dim hover:text-admin-value transition-all cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button 
                            type="submit"
                            disabled={isSaving}
                            className="px-6 py-2.5 bg-pace-purple hover:bg-pace-purple/90 text-white rounded-xl text-xs font-semibold shadow-sm hover:shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                        >
                            {isSaving ? (
                                <>
                                    <CustomLoader size="xs" color="white" />
                                    <span>{currentCustomer ? 'Saving...' : 'Creating...'}</span>
                                </>
                            ) : (
                                <>
                                    <UserPlus size={14} />
                                    <span>{currentCustomer ? 'Save Changes' : 'Create Subscriber'}</span>
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Wrong Account M-Pesa Claim Modal */}
            <ClaimPaymentModal
                isOpen={isClaimModalOpen}
                onClose={() => setIsClaimModalOpen(false)}
                onSuccess={() => fetchInitialData()}
            />

            {/* Custom Confirm Delete Modal */}
            <ConfirmModal
                isOpen={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                isLoading={isDeleting}
                type="danger"
                title="Delete Subscriber Account"
                description="Are you sure you want to permanently delete this subscriber? This will remove their credentials from MikroTik PPPoE secrets and terminate their internet profile."
                itemName={deleteTarget ? `${deleteTarget.name || deleteTarget.username} (${deleteTarget.account_number || deleteTarget.username})` : null}
                confirmText="Delete Subscriber"
            />

            {/* Bulk Reinitialize Users Worker Modal */}
            <Modal
                isOpen={isReinitModalOpen}
                onClose={() => !reinitWorker.running && setIsReinitModalOpen(false)}
                title="Reinitialize Users to MikroTik"
                description="Worker restores PPPoE secrets, passwords, profiles, disabled status, and exact 'Account | Name | Phone' comments from the database."
                type="primary"
                icon={RotateCcw}
                maxWidth="max-w-lg"
            >
                <div className="space-y-4 font-figtree">
                    <div className="space-y-1">
                        <label className="text-[11px] font-bold text-admin-dim uppercase tracking-wider pl-1">Target Router</label>
                        <select
                            value={reinitRouterId}
                            onChange={(e) => setReinitRouterId(e.target.value)}
                            disabled={reinitWorker.running}
                            className="w-full px-3.5 py-2.5 bg-pace-bg-subtle border border-pace-border rounded-xl text-sm font-semibold text-admin-value outline-none focus:border-pace-purple disabled:opacity-60"
                        >
                            <option value="all">All Routers</option>
                            {routersList.map(r => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                        </select>
                    </div>

                    <label className="flex items-center gap-2.5 rounded-xl border border-pace-border bg-pace-bg-subtle px-3.5 py-2.5 text-xs font-medium text-admin-value cursor-pointer">
                        <input
                            type="checkbox"
                            checked={syncPlansFirst}
                            onChange={(e) => setSyncPlansFirst(e.target.checked)}
                            disabled={reinitWorker.running}
                            className="w-4 h-4 accent-pace-purple rounded cursor-pointer"
                        />
                        <span>Sync PPPoE package profiles first before creating user secrets</span>
                    </label>

                    {(reinitWorker.running || reinitWorker.done) && (
                        <div className="space-y-3 rounded-xl border border-pace-border bg-pace-bg-subtle p-4">
                            <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="text-admin-value truncate">{reinitWorker.stage}</span>
                                <span className="font-mono text-pace-purple shrink-0">
                                    {reinitWorker.total > 0 ? `${reinitWorker.processed}/${reinitWorker.total}` : ''}
                                </span>
                            </div>
                            {reinitWorker.total > 0 && (
                                <div className="w-full h-2 bg-card-bg rounded-full overflow-hidden border border-pace-border">
                                    <div
                                        className="h-full bg-pace-purple transition-all duration-300"
                                        style={{ width: `${(reinitWorker.processed / reinitWorker.total) * 100}%` }}
                                    />
                                </div>
                            )}
                            <div className="flex items-center gap-4 text-xs font-semibold">
                                <span className="text-emerald-600 flex items-center gap-1">
                                    <CheckCircle2 size={13} /> Succeeded: {reinitWorker.succeeded}
                                </span>
                                {reinitWorker.failed > 0 && (
                                    <span className="text-red-500 flex items-center gap-1">
                                        <AlertCircle size={13} /> Failed: {reinitWorker.failed}
                                    </span>
                                )}
                            </div>
                            {reinitWorker.results.length > 0 && (
                                <div className="max-h-48 overflow-y-auto divide-y divide-pace-border rounded-lg border border-pace-border bg-card-bg text-xs">
                                    {reinitWorker.results.map((r, idx) => (
                                        <div key={`${r.id}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="font-mono font-semibold text-pace-purple truncate">{r.username}</p>
                                                <p className="text-[10px] text-admin-dim truncate">
                                                    {r.name || '-'} • {r.router_name || '-'}
                                                </p>
                                            </div>
                                            {r.ok ? (
                                                <span className="text-[11px] font-semibold text-emerald-600 shrink-0 capitalize">
                                                    {r.action || 'synced'}
                                                </span>
                                            ) : (
                                                <span className="text-[11px] font-mono text-red-500 truncate max-w-[200px]" title={r.error}>
                                                    {r.error}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                        {reinitWorker.running ? (
                            <button
                                type="button"
                                onClick={() => { cancelReinitRef.current = true }}
                                className="w-full py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                            >
                                Stop Worker
                            </button>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={() => setIsReinitModalOpen(false)}
                                    className="w-full sm:flex-1 py-2.5 rounded-xl border border-pace-border text-xs font-semibold text-admin-dim hover:bg-pace-bg-subtle cursor-pointer"
                                >
                                    Close
                                </button>
                                <button
                                    type="button"
                                    onClick={handleStartBulkReinit}
                                    className="w-full sm:flex-[2] py-2.5 rounded-xl bg-pace-purple text-white text-xs font-semibold hover:bg-pace-purple/90 flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <RotateCcw size={14} />
                                    <span>{reinitWorker.done ? 'Run Again' : 'Start Reinitialize Worker'}</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </Modal>
        </div>
    )
}

export default function CustomersPage() {
    return (
        <Suspense fallback={<TablePageSkeleton />}>
            <CustomersContent />
        </Suspense>
    )
}
