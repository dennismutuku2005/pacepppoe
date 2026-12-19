"use client"

import React, { useState, useEffect, useRef, Suspense } from 'react'
import { Plus, Edit3, Trash2, Layers, Activity, Search, DollarSign, Network, Users, RefreshCw, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react'
import { Badge } from '@/components/Badge'
import { AdminCardSkeleton, TablePageSkeleton } from '@/components/Skeleton'
import { planService } from '@/services/isp/plans'
import { routerService } from '@/services/isp/routers'
import { toast } from 'sonner'
import { Modal } from '@/components/Modal'
import { ConfirmModal } from '@/components/ConfirmModal'
import { HeaderActions, ReloadButton, CustomLoader } from '@/components/Loader'
import { cn } from '@/lib/utils'

function PackagesContent() {
    const [isLoading, setIsLoading] = useState(true)
    const [isSaving, setIsSaving] = useState(false)
    const [isRefreshing, setIsRefreshing] = useState(false)
    const [packages, setPackages] = useState([])
    const [routersList, setRoutersList] = useState([])
    const [search, setSearch] = useState('')
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [currentPackage, setCurrentPackage] = useState(null)
    const [deleteTarget, setDeleteTarget] = useState(null)
    const [isDeleting, setIsDeleting] = useState(false)
    const [reinitRowId, setReinitRowId] = useState(null)
    const [isReinitModalOpen, setIsReinitModalOpen] = useState(false)
    const [reinitRouterId, setReinitRouterId] = useState('all')
    const [reinitWorker, setReinitWorker] = useState({
        running: false,
        done: false,
        total: 0,
        processed: 0,
        succeeded: 0,
        failed: 0,
        results: []
    })
    const cancelReinitRef = useRef(false)
    const [formData, setFormData] = useState({ 
        name: '', 
        price: '', 
        bandwidth_limit: '', 
        router_id: ''
    })

    const fetchData = async () => {
        try {
            const [plansRes, routersRes] = await Promise.all([
                planService.getPlans(),
                routerService.getRouters()
            ])

            if (plansRes.status === 'success') {
                setPackages(plansRes.data || [])
            }
            if (routersRes.status === 'success') {
                setRoutersList(routersRes.data || [])
            }
        } catch (err) {
            console.error("Failed to load service plans data:", err)
            toast.error("Data Load Error", { description: "Failed to load service plans or routers from server." })
        } finally {
            setIsLoading(false)
            setIsRefreshing(false)
        }
    }

    useEffect(() => {
        fetchData()
    }, [])

    const handleRefresh = () => {
        setIsRefreshing(true)
        fetchData()
    }

    const handleOpenModal = (p = null) => {
        if (p) {
            setCurrentPackage(p)
            setFormData({ 
                name: p.name || '', 
                price: p.price !== undefined ? String(p.price) : '', 
                bandwidth_limit: p.bandwidth || '', 
                router_id: p.router_id ? String(p.router_id) : (routersList.length > 0 ? String(routersList[0].id) : '')
            })
        } else {
            setCurrentPackage(null)
            setFormData({ 
                name: '', 
                price: '', 
                bandwidth_limit: '', 
                router_id: routersList.length > 0 ? String(routersList[0].id) : ''
            })
        }
        setIsModalOpen(true)
    }

    const handleSave = async (e) => {
        e.preventDefault()
        if (!formData.name || !formData.price || !formData.bandwidth_limit || !formData.router_id) {
            toast.error('Validation Failed', {
                description: 'Please specify the Plan Name, Speed / Bandwidth, Target Router, and Monthly Price.'
            })
            return
        }

        setIsSaving(true)
        const payload = {
            name: formData.name.trim(),
            bandwidth_limit: formData.bandwidth_limit.trim(),
            price: parseFloat(formData.price),
            router_id: parseInt(formData.router_id)
        }

        try {
            if (currentPackage) {
                const res = await planService.updatePlan(currentPackage.id, payload)
                if (res?.status === 'success') {
                    toast.success('Plan Updated', {
                        description: `Service plan "${payload.name}" has been updated.`
                    })
                    setIsModalOpen(false)
                    await fetchData()
                } else {
                    toast.error('Update Failed', { description: res?.message || 'Could not update plan.' })
                }
            } else {
                const res = await planService.createPlan(payload)
                if (res?.status === 'success') {
                    toast.success('Plan Created', {
                        description: `New service plan "${payload.name}" has been created.`
                    })
                    setIsModalOpen(false)
                    await fetchData()
                } else {
                    toast.error('Creation Failed', { description: res?.message || 'Could not create plan.' })
                }
            }
        } catch (err) {
            console.error("Save plan error:", err)
            toast.error('Network Error', { description: err?.message || 'Failed to communicate with backend server.' })
        } finally {
            setIsSaving(false)
        }
    }

    const promptDelete = (p) => {
        if ((p.subscribers || 0) > 0) {
            toast.error('Decommission Denied', {
                description: `Cannot delete plan "${p.name}". There are ${p.subscribers} active subscribers currently on this tier.`
            })
            return
        }
        setDeleteTarget(p)
    }

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return
        setIsDeleting(true)
        try {
            const res = await planService.deletePlan(deleteTarget.id)
            if (res?.status === 'success') {
                toast.success('Plan Deleted', {
                    description: `Service plan "${deleteTarget.name}" has been removed from the service matrix.`
                })
                setDeleteTarget(null)
                await fetchData()
            } else {
                toast.error('Delete Failed', { description: res?.message || 'Could not delete plan.' })
            }
        } catch (err) {
            console.error("Delete plan error:", err)
            toast.error('Delete Failed', { description: err?.message || 'Failed to delete service plan.' })
        } finally {
            setIsDeleting(false)
        }
    }

    const handleReinitializeRow = async (p) => {
        if (!p?.id || reinitRowId) return
        setReinitRowId(p.id)
        try {
            const res = await planService.reinitializePlan(p.id)
            if (res?.status === 'success') {
                toast.success('Package Reinitialized', {
                    description: `"${p.name}" synced to MikroTik with comment "Pace Plan: ${p.name}".`
                })
            } else {
                toast.error('Reinitialize Failed', { description: res?.message || 'Could not sync package to MikroTik.' })
            }
        } catch (err) {
            toast.error('Reinitialize Error', { description: err?.message || 'Failed to reach MikroTik API.' })
        } finally {
            setReinitRowId(null)
        }
    }

    const openBulkReinitModal = () => {
        cancelReinitRef.current = false
        setReinitRouterId('all')
        setReinitWorker({
            running: false,
            done: false,
            total: 0,
            processed: 0,
            succeeded: 0,
            failed: 0,
            results: []
        })
        setIsReinitModalOpen(true)
    }

    const handleStartBulkReinit = async () => {
        const targets = reinitRouterId === 'all'
            ? packages
            : packages.filter(p => String(p.router_id) === String(reinitRouterId))

        if (targets.length === 0) {
            toast.error('No Packages', { description: 'No packages found for the selected router.' })
            return
        }

        cancelReinitRef.current = false
        setReinitWorker({
            running: true,
            done: false,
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
                const res = await planService.reinitializePlans({
                    router_id: reinitRouterId === 'all' ? '' : reinitRouterId,
                    ids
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
                total: targets.length,
                processed,
                succeeded,
                failed,
                results: [...allResults]
            })
        }

        if (cancelReinitRef.current) {
            toast.info('Worker Stopped', { description: `Reinitialized ${succeeded} of ${processed} processed packages before stopping.` })
        } else if (failed === 0) {
            toast.success('All Packages Reinitialized', { description: `${succeeded} package(s) synced to MikroTik with comments.` })
        } else {
            toast.warning('Reinitialize Completed With Errors', { description: `${succeeded} succeeded, ${failed} failed.` })
        }
    }

    const filteredPackages = packages.filter(p => 
        p.name?.toLowerCase().includes(search.toLowerCase()) ||
        p.bandwidth?.toLowerCase().includes(search.toLowerCase()) ||
        p.router_name?.toLowerCase().includes(search.toLowerCase())
    )

    if (isLoading && packages.length === 0) {
        return <TablePageSkeleton />
    }

    const totalPlans = packages.length
    const totalSubscribers = packages.reduce((sum, p) => sum + (p.subscribers || 0), 0)
    const avgPrice = totalPlans ? Math.round(packages.reduce((sum, p) => sum + Number(p.price || 0), 0) / totalPlans) : 0

    const cards = [
        {
            label: 'Total Tiers',
            value: totalPlans,
            icon: Layers,
            color: 'text-pace-purple',
            bg: 'bg-pace-purple/5',
            accent: 'bg-gradient-to-b from-pace-purple to-indigo-500',
            iconBorder: 'border-pace-purple/10 group-hover:border-pace-purple/30'
        },
        {
            label: 'Active Profiles',
            value: totalPlans,
            icon: Activity,
            color: 'text-emerald-500',
            bg: 'bg-emerald-500/5',
            accent: 'bg-gradient-to-b from-emerald-400 to-teal-500',
            iconBorder: 'border-emerald-500/10 group-hover:border-emerald-500/30'
        },
        {
            label: 'Avg Plan Price',
            value: `KES ${avgPrice.toLocaleString()}`,
            icon: DollarSign,
            color: 'text-blue-500',
            bg: 'bg-blue-500/5',
            accent: 'bg-gradient-to-b from-blue-400 to-cyan-500',
            iconBorder: 'border-blue-500/10 group-hover:border-blue-500/30'
        },
        {
            label: 'Total Subscribers',
            value: totalSubscribers,
            icon: Users,
            color: 'text-orange-500',
            bg: 'bg-orange-500/5',
            accent: 'bg-gradient-to-b from-orange-400 to-amber-500',
            iconBorder: 'border-orange-500/10 group-hover:border-orange-500/30'
        }
    ]

    return (
        <div className="space-y-6 animate-in fade-in duration-700 max-w-[1600px] mx-auto pb-10 font-figtree">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pace-border pb-6">
                <div>
                    <h1 className="text-xl font-medium text-admin-value tracking-tight">Service Plans</h1>
                    <p className="text-xs font-medium text-gray-400 mt-1">PPPOE Profiles & Subscription Pricing</p>
                </div>
                <HeaderActions>
                    <ReloadButton
                        onClick={handleRefresh}
                        isLoading={isRefreshing}
                        label="Refresh Plans"
                        title="Refresh plans"
                    />
                    <button
                        type="button"
                        onClick={openBulkReinitModal}
                        disabled={packages.length === 0}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-pace-purple/5 text-pace-purple border border-pace-purple/20 rounded-xl hover:bg-pace-purple/10 transition-all text-xs font-semibold cursor-pointer disabled:opacity-50"
                        title="Push all saved packages and comments back to MikroTik"
                    >
                        <RotateCcw size={14} />
                        <span>Reinitialize to MikroTik</span>
                    </button>
                    <button 
                        onClick={() => handleOpenModal()}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 bg-pace-purple text-white rounded-xl hover:bg-pace-purple/90 transition-all text-xs font-semibold shadow-sm active:scale-[0.98] cursor-pointer"
                    >
                        <Plus size={15} />
                        <span>Create Plan</span>
                    </button>
                </HeaderActions>
            </div>

            {/* Metrics Row */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {isLoading && packages.length === 0 ? (
                    [...Array(4)].map((_, i) => <AdminCardSkeleton key={i} />)
                ) : (
                    cards.map((card) => (
                        <div 
                            key={card.label} 
                            className="relative overflow-hidden group bg-gradient-to-br from-card-bg to-card-bg-subtle/70 border border-pace-border rounded-2xl p-3.5 sm:p-5 shadow-sm hover:border-pace-purple/30 hover:shadow-md transition-all duration-300 min-w-0"
                        >
                            {/* Left accent color strip */}
                            <div className={cn("absolute left-0 top-0 bottom-0 w-1", card.accent)} />
                            
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[11px] sm:text-xs font-medium text-admin-dim group-hover:text-admin-value transition-colors duration-300 truncate" title={card.label}>
                                        {card.label}
                                    </p>
                                    <p className="text-sm sm:text-base font-medium text-admin-value mt-1 group-hover:scale-[1.02] transition-transform origin-left duration-300 truncate tabular-nums">
                                        {card.value}
                                    </p>
                                </div>
                                <div className={cn("w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center border transition-all duration-300 shrink-0 group-hover:scale-105", card.iconBorder, card.bg)}>
                                    <card.icon className={cn(card.color, "w-3.5 h-3.5 sm:w-4 sm:h-4")} />
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* Controls */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="relative w-full sm:w-80 group">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-admin-dim group-focus-within:text-pace-purple transition-colors" size={14} />
                    <input
                        type="text"
                        placeholder="Search service profiles..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-card-bg border border-pace-border rounded-xl text-xs font-medium text-admin-value focus:outline-none focus:border-pace-purple transition-all"
                    />
                </div>
            </div>

            {/* Standardized Table View */}
            <div className="bg-card-bg border border-pace-border rounded-xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                    <table className="w-full text-left whitespace-nowrap">
                        <thead>
                            <tr className="bg-pace-bg-subtle/50 border-b border-pace-border font-bold text-admin-dim uppercase tracking-wider text-[10px]">
                                <th className="px-6 py-3.5">Plan Identity</th>
                                <th className="px-6 py-3.5 text-center">Speed Limit</th>
                                <th className="px-6 py-3.5">Router / Pool</th>
                                <th className="px-6 py-3.5 text-center">Subscribers</th>
                                <th className="px-6 py-3.5 text-right">Monthly Price</th>
                                <th className="px-6 py-3.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-pace-border">
                            {filteredPackages.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="py-24 text-center text-admin-dim text-sm font-medium">
                                        No service plans defined in database. Click "Create Plan" to add your first QoS tier.
                                    </td>
                                </tr>
                            ) : (
                                filteredPackages.map((p) => {
                                    return (
                                        <tr key={p.id} className="hover:bg-pace-bg-subtle/50 transition-all duration-200 group">
                                            <td className="px-6 py-3">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-pace-purple/10 flex items-center justify-center text-pace-purple font-bold text-xs shrink-0">
                                                        <Layers size={14} />
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-semibold text-admin-value">{p.name}</div>
                                                        <div className="text-[10px] text-admin-dim font-mono">{p.bandwidth}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-3 text-center">
                                                <Badge variant="info" className="text-[11px] font-mono font-semibold px-2.5 py-0.5">
                                                    {p.bandwidth}
                                                </Badge>
                                            </td>
                                            <td className="px-6 py-3">
                                                <div className="flex items-center gap-1.5 text-xs font-medium text-admin-dim">
                                                    <Network size={14} className="text-admin-dim/70 shrink-0" />
                                                    <span>{p.router_name || 'MikroTik'}</span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-3 text-center">
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-pace-bg-subtle text-admin-value border border-pace-border tabular-nums">
                                                    {p.subscribers || 0} users
                                                </span>
                                            </td>
                                            <td className="px-6 py-3 text-right">
                                                <span className="text-xs font-bold text-admin-value tabular-nums font-mono">
                                                    KES {Number(p.price).toLocaleString()}
                                                </span>
                                            </td>
                                            <td className="px-6 py-3 text-right">
                                                <div className="flex justify-end items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReinitializeRow(p)}
                                                        disabled={reinitRowId === p.id}
                                                        className="p-1.5 text-admin-dim hover:text-emerald-600 hover:bg-emerald-500/10 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                                        title="Reinitialize profile & comment on MikroTik"
                                                    >
                                                        <RotateCcw size={14} className={cn(reinitRowId === p.id && "animate-spin text-emerald-600")} />
                                                    </button>
                                                    <button 
                                                        onClick={() => handleOpenModal(p)}
                                                        className="p-1.5 text-admin-dim hover:text-pace-purple hover:bg-pace-purple/10 rounded-lg transition-all"
                                                        title="Edit Plan"
                                                    >
                                                        <Edit3 size={14} />
                                                    </button>
                                                    <button 
                                                        onClick={() => promptDelete(p)}
                                                        className="p-1.5 text-admin-dim hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-all cursor-pointer"
                                                        title="Delete Plan"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Plan Create / Edit Modal */}
            <Modal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                title={currentPackage ? 'Edit Service Plan' : 'Create Service Plan'}
                description={currentPackage ? `Updating QoS profile configuration for ${currentPackage.name}` : 'Create a new bandwidth QoS queuing profile and price for MikroTik.'}
                maxWidth="max-w-md"
            >
                <form onSubmit={handleSave} className="space-y-4 font-figtree">
                    <div className="space-y-1">
                        <label className="text-[11px] font-bold text-admin-dim uppercase tracking-wider pl-1">Target Router</label>
                        <select 
                            required
                            value={formData.router_id}
                            onChange={(e) => setFormData({...formData, router_id: e.target.value})}
                            className="w-full px-3.5 py-2.5 bg-pace-bg-subtle border border-pace-border rounded-xl text-sm font-semibold text-admin-value outline-none focus:border-pace-purple transition-all"
                        >
                            <option value="">Select Router</option>
                            {routersList.map(r => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                        </select>
                        <p className="text-[10px] text-admin-dim pl-1">Target NAS router for queue profile assignment</p>
                    </div>

                    <div className="space-y-1">
                        <label className="text-[11px] font-bold text-admin-dim uppercase tracking-wider pl-1">Plan Identity (Name)</label>
                        <input 
                            type="text" required
                            value={formData.name}
                            onChange={(e) => setFormData({...formData, name: e.target.value})}
                            placeholder="e.g. Bronze 5Mbps"
                            className="w-full px-3.5 py-2.5 bg-pace-bg-subtle border border-pace-border rounded-xl text-sm font-medium text-admin-value outline-none focus:border-pace-purple transition-all"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-admin-dim uppercase tracking-wider pl-1">Speed Limit</label>
                            <input 
                                type="text" required
                                value={formData.bandwidth_limit}
                                onChange={(e) => setFormData({...formData, bandwidth_limit: e.target.value})}
                                placeholder="5M/5M"
                                className="w-full px-3.5 py-2.5 bg-pace-bg-subtle border border-pace-border rounded-xl text-sm font-semibold text-pace-purple outline-none focus:border-pace-purple transition-all font-mono"
                            />
                            <p className="text-[10px] text-admin-dim pl-1">e.g. 5M/5M, 10M/10M</p>
                        </div>
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-admin-dim uppercase tracking-wider pl-1">Monthly Price (KES)</label>
                            <input 
                                type="text" required inputMode="decimal"
                                value={formData.price}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '' || /^[0-9]*\.?[0-9]*$/.test(val)) {
                                        setFormData(prev => ({ ...prev, price: val }));
                                    }
                                }}
                                placeholder="1500"
                                className="w-full px-3.5 py-2.5 bg-pace-bg-subtle border border-pace-border rounded-xl text-sm font-semibold text-admin-value outline-none focus:border-pace-purple transition-all font-mono"
                            />
                            <p className="text-[10px] text-admin-dim pl-1">Billing tariff</p>
                        </div>
                    </div>

                    {/* Stacked End-to-End Action Buttons */}
                    <div className="pt-2 flex flex-col gap-2.5">
                        <button 
                            type="submit"
                            disabled={isSaving}
                            className="w-full py-3 bg-pace-purple text-white rounded-xl text-xs font-semibold hover:opacity-95 shadow-none transition-all active:scale-[0.99] disabled:opacity-50 flex items-center justify-center cursor-pointer"
                        >
                            {isSaving ? 'Saving...' : (currentPackage ? 'Save Changes' : 'Create Plan')}
                        </button>
                        <button 
                            type="button" 
                            onClick={() => setIsModalOpen(false)}
                            className="w-full py-2.5 border border-pace-border rounded-xl text-xs font-semibold text-admin-dim hover:bg-pace-bg-subtle transition-all cursor-pointer"
                        >
                            Cancel
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Custom Delete Confirmation Modal */}
            <ConfirmModal
                isOpen={!!deleteTarget}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                isLoading={isDeleting}
                title="Delete Service Plan"
                description={`Are you sure you want to permanently remove this service plan? This profile will also be decommissioned from the MikroTik router.`}
                itemName={deleteTarget ? `${deleteTarget.name} (${deleteTarget.bandwidth || 'QoS'}) — KES ${Number(deleteTarget.price || 0).toLocaleString()}` : null}
                confirmText="Delete Plan"
                cancelText="Cancel"
                type="danger"
            />

            {/* Bulk Reinitialize Packages Worker Modal */}
            <Modal
                isOpen={isReinitModalOpen}
                onClose={() => !reinitWorker.running && setIsReinitModalOpen(false)}
                title="Reinitialize Packages to MikroTik"
                description="Recreate missing PPPoE profiles and restore QoS limits + 'Pace Plan: {name}' comments on MikroTik."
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
                            <option value="all">All Routers ({packages.length} packages)</option>
                            {routersList.map(r => {
                                const cnt = packages.filter(p => String(p.router_id) === String(r.id)).length
                                return (
                                    <option key={r.id} value={r.id}>
                                        {r.name} ({cnt} packages)
                                    </option>
                                )
                            })}
                        </select>
                    </div>

                    {(reinitWorker.running || reinitWorker.done) && (
                        <div className="space-y-3 rounded-xl border border-pace-border bg-pace-bg-subtle p-4">
                            <div className="flex items-center justify-between text-xs font-semibold">
                                <span className="text-admin-value">
                                    Progress: {reinitWorker.processed} / {reinitWorker.total}
                                </span>
                                <span className="font-mono text-pace-purple">
                                    {reinitWorker.total > 0 ? Math.round((reinitWorker.processed / reinitWorker.total) * 100) : 0}%
                                </span>
                            </div>
                            <div className="w-full h-2 bg-card-bg rounded-full overflow-hidden border border-pace-border">
                                <div
                                    className="h-full bg-pace-purple transition-all duration-300"
                                    style={{ width: `${reinitWorker.total > 0 ? (reinitWorker.processed / reinitWorker.total) * 100 : 0}%` }}
                                />
                            </div>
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
                                <div className="max-h-44 overflow-y-auto divide-y divide-pace-border rounded-lg border border-pace-border bg-card-bg text-xs">
                                    {reinitWorker.results.map((r, idx) => (
                                        <div key={`${r.id}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="font-semibold text-admin-value truncate">{r.name}</p>
                                                <p className="text-[10px] text-admin-dim truncate">{r.router_name}</p>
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
                                    <span>{reinitWorker.done ? 'Run Again' : 'Start Reinitialize'}</span>
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </Modal>
        </div>
    )
}

export default function PackagesPage() {
    return (
        <Suspense fallback={<TablePageSkeleton />}>
            <PackagesContent />
        </Suspense>
    )
}